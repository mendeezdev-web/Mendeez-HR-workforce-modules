import { DbError, dbDelete, dbInsert, dbSelect, dbUpdate, dbUpsert, eq } from "@/lib/api/db";
import { live, readEntries, type CardEntry } from "@/lib/live/card-entries";

// The dollar card that pays ad platforms and subscriptions (port of finance-dashboard/api/spend/card.js).
// WHO: the finance module only (the /finance layout gates it). WHAT IT HOLDS: one row per charge or top-up: date, merchant
// text (charges), dollars, and for top-ups the rupees paid. No card number, no tracking id, no name of the person a top-up
// was bought from: the browser drops those before anything is sent (card-sheet.ts).
// STORE: Supabase tables app_card_uploads, app_card_rows, app_card_answers, app_card_seen, plus the e-commerce team's
// typed top-ups and spends (card-entries.ts). The sheet is the history up to its last date; entries dated after it are
// added on and move the balance; entries on or before it are covered by the sheet and not counted.
// Server-only. Every read and write THROWS on failure.

const MAX_ROWS = 6000;
const PAGE = 1000;
const CHUNK = 1000;

export type Verdict = "business" | "not_business";
export type ChargeStored = { d: string; t: "c"; raw: string; k: string; usd: number };
export type TopupStored = { d: string; t: "u"; usd: number; pkr: number | null };
export type Store = {
  schema: 1;
  rows: (ChargeStored | TopupStored)[];
  answers: Record<string, Verdict>;
  seen: Record<string, { by: string; at: string }>;
  balance_usd: number | null;
  /** how the balance was reached, in words */
  balance_note: string;
  uploads: { at: string; by: string; rows: number; last_date: string }[];
  /** rows that came from the last sheet upload (the first `sheet_count` of `rows`) */
  sheet_count: number;
  /** e-com entries counted on top of the sheet, and those on or before the sheet's last date (not counted) */
  entries: { counted: CardEntry[]; covered: CardEntry[]; all: CardEntry[] };
};
export type IncomingRow = { d: string; desc?: string; dr?: number; cr?: number; pkr?: number | null };

// Merchant text on the card -> a line. Order matters: the first match wins.
const MERCHANTS: { key: string; label: string; group: "ads" | "tools"; re: RegExp }[] = [
  { key: "snapchat", label: "Snapchat ads", group: "ads", re: /SNAP/ },
  { key: "google_ads", label: "Google ads", group: "ads", re: /GOOGLE\s*\*?\s*ADS/ },
  { key: "tiktok", label: "TikTok ads", group: "ads", re: /TIKTOK/ },
  { key: "meta_verified", label: "Meta Verified", group: "tools", re: /META VERIFIED/ },
  { key: "meta", label: "Meta (Facebook) charges", group: "ads", re: /FACEBK|FACEBOOK|META PLATFORMS/ },
  { key: "shopify", label: "Shopify", group: "tools", re: /SHOPIFY/ },
  { key: "claude", label: "Claude (Anthropic)", group: "tools", re: /ANTHROPIC|CLAUDE/ },
  { key: "klaviyo", label: "Klaviyo", group: "tools", re: /KLAVIYO/ },
  { key: "vercel", label: "Vercel", group: "tools", re: /VERCEL/ },
  { key: "wearview", label: "WearView", group: "tools", re: /WEARVIEW/ },
  { key: "higgsfield", label: "Higgsfield", group: "tools", re: /HIGGSFIELD/ },
  { key: "canva", label: "Canva", group: "tools", re: /CANVA/ },
  { key: "openai", label: "OpenAI (ChatGPT)", group: "tools", re: /OPENAI|CHATGPT/ },
  { key: "midjourney", label: "Midjourney", group: "tools", re: /MIDJOURNEY/ },
  { key: "google_one", label: "Google One", group: "tools", re: /GOOGLE ONE/ },
  { key: "google_other", label: "Google (other)", group: "tools", re: /GOOGLE/ },
];
const MERCHANT_BY_KEY = new Map(MERCHANTS.map((m) => [m.key, m]));

// "CARD CHARGE (SNAP *SNAP ADS)" -> "SNAP *SNAP ADS"; long digit runs (account ids) are cut out.
export function merchantText(desc: unknown) {
  let t = String(desc || "").toUpperCase().replace(/\s+/g, " ").trim();
  const m = t.match(/^CARD CHARGE\s*\((.*)\)\s*$/);
  if (m) t = m[1].trim();
  return t.replace(/[0-9]{5,}/g, "#").replace(/[^A-Z0-9 #*&.'\-]/g, "").slice(0, 60).trim();
}
function classify(raw: string) {
  const hit = MERCHANTS.find((x) => x.re.test(raw));
  return hit ? hit.key : "other";
}
const r2 = (x: number) => Math.round(Number(x) * 100) / 100;
const isDate = (s: unknown) => {
  if (!/^20[0-9]{2}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$/.test(String(s))) return false;
  const d = new Date(String(s) + "T00:00:00Z");
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};
function amount(v: unknown, max: number) {
  if (v === undefined || v === null || v === "") return 0;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > max) throw new Error("an amount is not a plain number in range");
  return n;
}

// Browser rows -> stored rows. Throws on anything malformed; drops everything that is not needed.
export function cleanRows(input: unknown): (ChargeStored | TopupStored)[] {
  if (!Array.isArray(input) || !input.length) throw new Error("no rows");
  if (input.length > MAX_ROWS) throw new Error(`too many rows (${MAX_ROWS} at most)`);
  const out: (ChargeStored | TopupStored)[] = [];
  for (const raw of input as IncomingRow[]) {
    if (!raw || typeof raw !== "object") throw new Error("a row is not an object");
    if (!isDate(raw.d)) throw new Error("a row has a date that is not YYYY-MM-DD");
    const dr = amount(raw.dr, 100000);
    const cr = amount(raw.cr, 1000000);
    if (dr > 0 && cr > 0) throw new Error("a row has both a charge and a top-up");
    if (dr === 0 && cr === 0) continue;
    if (dr > 0) {
      const text = merchantText(raw.desc);
      out.push({ d: raw.d, t: "c", raw: text, k: classify(text), usd: r2(dr) });
    } else {
      const pkr = amount(raw.pkr, 500000000);
      out.push({ d: raw.d, t: "u", usd: r2(cr), pkr: pkr > 0 ? Math.round(pkr) : null });
    }
  }
  if (!out.length) throw new Error("no charge or top-up in the file");
  return out;
}

export type MonthLine = { key: string; label: string; group: string; n: number; usd: number; pkr: number; uncosted_usd: number };
export type MonthSummary = {
  month: string;
  usd: number;
  pkr: number;
  uncosted_usd: number;
  topups: { n: number; usd: number; pkr: number; cost_per_usd: number | null };
  lines: MonthLine[];
};
export type Summary = {
  rows: number;
  first_date: string | null;
  last_date: string | null;
  balance_usd: number | null;
  last_upload: Store["uploads"][number] | null;
  months: MonthSummary[];
  unknown: { raw: string; n: number; usd: number; last: string }[];
  doubles: { id: string; label: string; usd: number; first: string; second: string }[];
  cost_note: string;
};

// Stored rows -> what the screen shows. Rupee cost of a charge = dollars x what the last top-up really cost per dollar
// (rupees paid / dollars received, commission included). No market rate is guessed.
export function summarize(store: Store): Summary {
  const rows = store.rows || [];
  const answers = store.answers || {};
  const seen = store.seen || {};
  type MonthAcc = { month: string; lines: Record<string, MonthLine>; usd: number; pkr: number; uncosted_usd: number; topups: { n: number; usd: number; pkr: number } };
  const months: Record<string, MonthAcc> = {};
  const unknown: Record<string, { raw: string; n: number; usd: number; last: string }> = {};
  const doubles: Summary["doubles"] = [];
  let cost: number | null = null;
  const lastCharge: Record<string, string> = {};
  const M = (ym: string) => (months[ym] ||= { month: ym, lines: {}, usd: 0, pkr: 0, uncosted_usd: 0, topups: { n: 0, usd: 0, pkr: 0 } });

  for (const r of rows) {
    const mo = M(r.d.slice(0, 7));
    if (r.t === "u") {
      mo.topups.n++;
      mo.topups.usd += r.usd;
      if (r.pkr) { mo.topups.pkr += r.pkr; cost = r.pkr / r.usd; }
      continue;
    }
    let key = r.k;
    const known = MERCHANT_BY_KEY.get(r.k);
    let label = known?.label || "";
    let group = known?.group || "";
    if (key === "other") {
      const a = answers[r.raw];
      if (a === "not_business") continue; // answered: not ours, counted nowhere
      label = r.raw || "No description";
      group = "other";
      key = "other:" + r.raw;
      if (a !== "business") {
        const u = (unknown[r.raw] ||= { raw: r.raw, n: 0, usd: 0, last: r.d });
        u.n++;
        u.usd += r.usd;
        if (r.d > u.last) u.last = r.d;
      }
    }
    const pkr = cost != null ? r.usd * cost : null;
    const l = (mo.lines[key] ||= { key, label, group, n: 0, usd: 0, pkr: 0, uncosted_usd: 0 });
    l.n++;
    l.usd += r.usd;
    mo.usd += r.usd;
    if (pkr == null) { l.uncosted_usd += r.usd; mo.uncosted_usd += r.usd; }
    else { l.pkr += pkr; mo.pkr += pkr; }
    // a possible double: same merchant, same amount, within 3 days. Ad platforms bill many equal slices, so skip them.
    if (group !== "ads") {
      const id = r.d + "|" + key + "|" + r.usd;
      const prev = lastCharge[key + "|" + r.usd];
      if (prev && (new Date(r.d).getTime() - new Date(prev).getTime()) / 864e5 <= 3 && !seen[id]) {
        doubles.push({ id, label, usd: r.usd, first: prev, second: r.d });
      }
      lastCharge[key + "|" + r.usd] = r.d;
    }
  }

  const list: MonthSummary[] = Object.values(months)
    .sort((a, b) => (a.month < b.month ? 1 : -1))
    .map((m) => ({
      month: m.month,
      usd: r2(m.usd),
      pkr: Math.round(m.pkr),
      uncosted_usd: r2(m.uncosted_usd),
      topups: { n: m.topups.n, usd: r2(m.topups.usd), pkr: Math.round(m.topups.pkr), cost_per_usd: m.topups.usd && m.topups.pkr ? r2(m.topups.pkr / m.topups.usd) : null },
      lines: Object.values(m.lines)
        .sort((a, b) => b.usd - a.usd)
        .map((l) => ({ key: l.key, label: l.label, group: l.group, n: l.n, usd: r2(l.usd), pkr: Math.round(l.pkr), uncosted_usd: r2(l.uncosted_usd) })),
    }));

  const last = rows.length ? rows[rows.length - 1] : null;
  return {
    rows: rows.length,
    first_date: rows.length ? rows[0].d : null,
    last_date: last ? last.d : null,
    balance_usd: store.balance_usd ?? null,
    last_upload: (store.uploads || [])[0] || null,
    months: list.slice(0, 18),
    unknown: Object.values(unknown).sort((a, b) => b.usd - a.usd).map((u) => ({ ...u, usd: r2(u.usd) })).slice(0, 40),
    doubles: doubles.slice(-20).reverse(),
    cost_note: "Rupees = dollars charged x what the last top-up before it really cost per dollar (rupees paid / dollars received, commission included).",
  };
}

// ---- store -------------------------------------------------------------------------------------------------------------------
type UploadRow = { id: number; at: string; by: string; row_count: number; last_date: string; balance_usd: number | null; complete: boolean };
type CardRow = { d: string; kind: "charge" | "topup"; merchant_raw: string | null; merchant_key: string | null; usd: number; pkr: number | null };
type AnswerRow = { merchant: string; verdict: Verdict };
type SeenRow = { pair_id: string; by: string; at: string };

function fromUpload(u: UploadRow): Store["uploads"][number] {
  return { at: u.at, by: u.by, rows: u.row_count, last_date: u.last_date };
}

function fromCardRow(r: CardRow): ChargeStored | TopupStored {
  if (r.kind === "charge") {
    return { d: r.d, t: "c", raw: r.merchant_raw ?? "", k: r.merchant_key ?? "other", usd: Number(r.usd) };
  }
  return { d: r.d, t: "u", usd: Number(r.usd), pkr: r.pkr == null ? null : Number(r.pkr) };
}

function toCardInsert(r: ChargeStored | TopupStored, uploadId: number) {
  if (r.t === "c") {
    return { upload_id: uploadId, d: r.d, kind: "charge", merchant_raw: r.raw, merchant_key: r.k, usd: r.usd, pkr: null };
  }
  return { upload_id: uploadId, d: r.d, kind: "topup", merchant_raw: null, merchant_key: null, usd: r.usd, pkr: r.pkr };
}

// Reads every row of a table in pages. PostgREST silently caps one response, so a single read could drop rows.
// Paging advances by the rows actually returned, so a lower server cap cannot skip rows either.
async function selectAll<T>(table: string, query: string, order: string): Promise<T[]> {
  const out: T[] = [];
  for (;;) {
    const page = await dbSelect<T>(table, `${query}&order=${order}&limit=${PAGE}&offset=${out.length}`);
    if (!page.length) return out;
    out.push(...page);
  }
}

export function fromEntry(e: CardEntry): ChargeStored | TopupStored {
  if (e.kind === "charge") {
    const raw = merchantText(e.desc);
    return { d: e.d, t: "c", raw, k: classify(raw), usd: r2(e.usd) };
  }
  return { d: e.d, t: "u", usd: r2(e.usd), pkr: e.pkr && e.pkr > 0 ? Math.round(e.pkr) : null };
}

/** The sheet rows with the e-com entries added on after the sheet's last date, and the balance that follows. */
export function mergeEntries(sheet: (ChargeStored | TopupStored)[], sheetBalance: number | null, sheetLast: string | null, all: CardEntry[]) {
  const active = live(all);
  const counted = sheetLast ? active.filter((e) => e.d > sheetLast) : active;
  const covered = sheetLast ? active.filter((e) => e.d <= sheetLast) : [];
  const net = counted.reduce((acc, e) => acc + (e.kind === "topup" ? e.usd : -e.usd), 0);
  let balance: number | null;
  let note: string;
  if (sheetLast) {
    balance = sheetBalance == null ? null : r2(sheetBalance + net);
    note = sheetBalance == null
      ? "The last sheet upload had no balance, so none is shown."
      : counted.length
        ? `Sheet balance to ${sheetLast}, plus ${counted.length} e-com ${counted.length === 1 ? "entry" : "entries"} since`
        : `From the sheet upload to ${sheetLast}`;
  } else {
    balance = counted.length ? r2(net) : null;
    note = counted.length ? "Top-ups less spends entered by e-com; no sheet opening balance" : "Nothing entered yet";
  }
  return { rows: [...sheet, ...counted.map(fromEntry)], balance, note, counted, covered };
}

export async function readStore(): Promise<Store> {
  const uploads = await dbSelect<UploadRow>("app_card_uploads", "select=*&complete=is.true&order=id.desc&limit=20");
  const latest = uploads[0];
  const sheet = latest
    ? (await selectAll<CardRow>("app_card_rows", `select=d,kind,merchant_raw,merchant_key,usd,pkr&upload_id=${eq(latest.id)}`, "id.asc")).map(fromCardRow)
    : [];
  const answers = await selectAll<AnswerRow>("app_card_answers", "select=*", "merchant.asc");
  const seen = await selectAll<SeenRow>("app_card_seen", "select=*", "pair_id.asc");
  const { entries } = await readEntries();
  const m = mergeEntries(sheet, latest?.balance_usd == null ? null : Number(latest.balance_usd), latest?.last_date ?? null, entries);
  return {
    schema: 1,
    rows: m.rows,
    answers: Object.fromEntries(answers.map((a) => [a.merchant, a.verdict])),
    seen: Object.fromEntries(seen.map((s) => [s.pair_id, { by: s.by, at: s.at }])),
    balance_usd: m.balance,
    balance_note: m.note,
    uploads: uploads.map(fromUpload),
    sheet_count: sheet.length,
    entries: { counted: m.counted, covered: m.covered, all: entries },
  };
}

export class NeedsAck extends Error {}

// Replaces the stored rows with the sheet (the sheet is the whole history). Refuses a much shorter file, or one that
// ends earlier, unless the caller confirmed it is the newer file.
export async function uploadRows(rowsIn: unknown, balance: number | null, by: string, ack: boolean): Promise<Summary> {
  const rows = cleanRows(rowsIn);
  const cur = await readStore();
  const oldCount = cur.sheet_count;
  const oldLast = cur.uploads[0]?.last_date ?? null;
  const newLast = rows[rows.length - 1].d;
  if (!ack && oldCount && (rows.length < oldCount * 0.9 || (oldLast && newLast < oldLast))) {
    throw new NeedsAck(`This file has ${rows.length} rows ending ${newLast}; the stored sheet has ${oldCount} ending ${oldLast}. Confirm if this really is the newer file.`);
  }
  const balanceStored = balance === null ? null : r2(balance);
  // Order matters: the upload row first, its rows next, `complete` last. Until `complete` is set, readers ignore it.
  const [up] = await dbInsert<UploadRow>("app_card_uploads", [{ by, row_count: rows.length, last_date: newLast, balance_usd: balanceStored, complete: false }]);
  if (!up) throw new DbError("app_card_uploads insert returned no row");
  for (let i = 0; i < rows.length; i += CHUNK) {
    await dbInsert("app_card_rows", rows.slice(i, i + CHUNK).map((r) => toCardInsert(r, up.id)));
  }
  await dbUpdate<UploadRow>("app_card_uploads", `id=${eq(up.id)}`, { complete: true });
  // The old rows and any unfinished upload are no longer read. Removing them is tidy-up; a failure here changes nothing on screen.
  await dbDelete("app_card_rows", `upload_id=lt.${up.id}`);
  const m = mergeEntries(rows, balanceStored, newLast, cur.entries.all);
  const next: Store = {
    ...cur,
    rows: m.rows,
    balance_usd: m.balance,
    balance_note: m.note,
    sheet_count: rows.length,
    entries: { counted: m.counted, covered: m.covered, all: cur.entries.all },
    uploads: [fromUpload(up), ...(cur.uploads || []).slice(0, 19)],
  };
  return summarize(next);
}

export async function answerMerchant(rawIn: string, verdict: Verdict): Promise<Summary> {
  const raw = merchantText(rawIn);
  if (!raw || !["business", "not_business"].includes(verdict)) throw new Error("answer needs a merchant and a verdict of business or not_business");
  const cur = await readStore();
  if (!cur.rows.some((r) => r.t === "c" && r.k === "other" && r.raw === raw)) throw new Error("no such unknown merchant");
  await dbUpsert("app_card_answers", [{ merchant: raw, verdict }], "merchant");
  // not business: the charges are dropped from the stored ledger as well, not only hidden
  if (verdict === "not_business") {
    await dbDelete("app_card_rows", `kind=eq.charge&merchant_key=eq.other&merchant_raw=${eq(raw)}`);
  }
  const next: Store = {
    ...cur,
    answers: { ...cur.answers, [raw]: verdict },
    rows: verdict === "not_business" ? cur.rows.filter((r) => !(r.t === "c" && r.k === "other" && r.raw === raw)) : cur.rows,
  };
  return summarize(next);
}

export async function markSeen(idIn: string, by: string): Promise<Summary> {
  const id = String(idIn || "").slice(0, 120);
  if (!/^20[0-9]{2}-[0-9]{2}-[0-9]{2}\|/.test(id)) throw new Error("seen needs the id of a flagged pair");
  const cur = await readStore();
  const at = new Date().toISOString();
  await dbUpsert("app_card_seen", [{ pair_id: id, by, at }], "pair_id");
  const next: Store = { ...cur, seen: { ...cur.seen, [id]: { by, at } } };
  return summarize(next);
}

export async function currentSummary(): Promise<Summary> {
  return summarize(await readStore());
}