import { readAppConfig } from "@/lib/live/app-config";
import { SERVE_STALE, cached } from "@/lib/services/cache";
import { timed } from "@/lib/services/timing";

const FRESH_MS = 60_000;

const SECTIONS: Record<number, { label: string; stmt: "BS" | "PL"; kind: "asset" | "equity" | "liab" | "income" | "expense" }> = {
  1000: { label: "Non-Current Assets", stmt: "BS", kind: "asset" },
  1100: { label: "Current Assets", stmt: "BS", kind: "asset" },
  1200: { label: "Equity", stmt: "BS", kind: "equity" },
  1300: { label: "Non-Current Liabilities", stmt: "BS", kind: "liab" },
  1400: { label: "Current Liabilities", stmt: "BS", kind: "liab" },
  1500: { label: "Revenue", stmt: "PL", kind: "income" },
  1600: { label: "Other Income", stmt: "PL", kind: "income" },
  1700: { label: "Cost of Sales", stmt: "PL", kind: "expense" },
  1800: { label: "Administrative Expenses", stmt: "PL", kind: "expense" },
  1900: { label: "Selling Expenses", stmt: "PL", kind: "expense" },
  2000: { label: "Marketing Expenses", stmt: "PL", kind: "expense" },
  2100: { label: "Financial Cost", stmt: "PL", kind: "expense" },
  2200: { label: "Taxation", stmt: "PL", kind: "expense" },
};

export type GlLine = { label: string; amount: number };

export type GlMonth = {
  from: string;
  to: string;
  generated: string;
  pl: GlLine[];
  income: number;
  expense: number;
  net: number;
  assets: number;
  liabilities: number;
  equity: number;
  resultOnPl: number;
  imbalance: number;
  unclassified: number;
  rows: number;
};

type Account = { sort?: number; c2?: string; desc?: string };
type TrialRow = { AccountCode?: string | number; ActBal?: number; ClosingBal?: number };


function pad(code: unknown) {
  const c = String(code ?? "").trim();
  return /^\d+$/.test(c) && c.length < 14 ? c.padStart(14, "0") : c;
}

function pktParts() {
  const pkt = new Date(Date.now() + 5 * 3600 * 1000);
  const y = pkt.getUTCFullYear();
  const m = pkt.getUTCMonth() + 1;
  const d = pkt.getUTCDate();
  const stamp = pkt.toISOString().slice(0, 16).replace("T", " ");
  const mm = String(m).padStart(2, "0");
  const dd = String(d).padStart(2, "0");
  return { from: `${mm}/01/${y}`, to: `${mm}/${dd}/${y}`, stamp, month: `${y}-${mm}` };
}

async function accounts(): Promise<Record<string, Account>> {
  const parsed = await readAppConfig<{ accounts?: Record<string, Account> }>("gl_classification");
  if (!parsed) throw new Error("The GL classification is not available: it is not saved in the app yet, or the app could not read it.");
  return parsed.accounts || {};
}

async function trialBalance(from: string, to: string) {
  const key = process.env.GTECH_API_KEY?.trim();
  const base = (process.env.GTECH_API_BASE || "https://mandeez.gtech-api.com/api/post").replace(/\/$/, "");
  if (!key) throw new Error("missing-gl-key");
  const url = new URL(`${base}/TrialBalance`);
  url.searchParams.set("api", key);
  url.searchParams.set("DateFrom", from);
  url.searchParams.set("DateTo", to);
  let last = "GL request failed";
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      // the label names the date range only: the URL carries the API key and must not reach the log
      const data = await timed("gl", `TrialBalance ${from}..${to} (try ${attempt})`, async () => {
        const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(45000) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return JSON.parse(await res.text()) as unknown;
      });
      if (!Array.isArray(data)) throw new Error("GL response was not a list");
      return data as TrialRow[];
    } catch (e) {
      last = e instanceof Error ? e.message : last;
      if (attempt < 3) await new Promise((r) => setTimeout(r, 800 * attempt));
    }
  }
  throw new Error(last);
}

/**
 * One ledger account's movement over [from, to] (YYYY-MM-DD, inclusive), summed over every sector GTech splits it into:
 * opening, debits, credits, closing. Raw signs as GTech gives them (debit +). Used by the bank reconciliation: for a bank
 * ledger the debits are money in and the credits money out. Throws when the GL API cannot be read.
 */
export async function glAccountTotals(codes: string[], from: string, to: string) {
  const us = (iso: string) => `${iso.slice(5, 7)}/${iso.slice(8, 10)}/${iso.slice(0, 4)}`;
  const rows = await trialBalance(us(from), us(to));
  const out = new Map<string, { name: string; opening: number; debit: number; credit: number; closing: number }>();
  for (const code of codes) out.set(code, { name: "", opening: 0, debit: 0, credit: 0, closing: 0 });
  for (const r of rows as (TrialRow & { AccountName?: string; OPBal?: number; ActBalDebit?: number; ActBalCredit?: number })[]) {
    const x = out.get(pad(r.AccountCode));
    if (!x) continue;
    x.name = x.name || String(r.AccountName || "");
    x.opening += Number(r.OPBal) || 0;
    x.debit += Number(r.ActBalDebit) || 0;
    x.credit += Number(r.ActBalCredit) || 0;
    x.closing += Number(r.ClosingBal) || 0;
  }
  return out;
}

export type GlTrialRow = { AccountCode: string; AccountName: string; SectorName: string; LocationName: string; ActBalDebit: number; ActBalCredit: number };

/** The trial balance rows over [from, to] (YYYY-MM-DD, inclusive), one per account and sector, account codes padded. */
export async function glTrialRows(from: string, to: string): Promise<GlTrialRow[]> {
  const us = (iso: string) => `${iso.slice(5, 7)}/${iso.slice(8, 10)}/${iso.slice(0, 4)}`;
  const rows = (await trialBalance(us(from), us(to))) as (TrialRow & { AccountName?: string; SectorName?: string; LocationName?: string; ActBalDebit?: number; ActBalCredit?: number })[];
  return rows.map((r) => ({
    AccountCode: pad(r.AccountCode),
    AccountName: String(r.AccountName || ""),
    SectorName: String(r.SectorName || "").trim(),
    LocationName: String(r.LocationName || "").trim(),
    ActBalDebit: Number(r.ActBalDebit) || 0,
    ActBalCredit: Number(r.ActBalCredit) || 0,
  }));
}

export function glConfigured() {
  return Boolean(process.env.GTECH_API_KEY?.trim());
}

/**
 * This month's trial balance from the GTech ledger API (about 20 s per read). On the shared feed cache with a saved
 * copy and on the 5-minute schedule, so the CEO, P&L and ledger pages show the last read at once. Keyed by month, so
 * the 1st never shows last month's figures.
 */
export function getGlMonth(): Promise<GlMonth> {
  return cached(`gl:month:${pktParts().month}`, FRESH_MS / 1000, buildGlMonth, SERVE_STALE);
}

async function buildGlMonth(): Promise<GlMonth> {
  const { from, to, stamp } = pktParts();
  const map = await accounts();
  const rows = await trialBalance(from, to);
  const pl = new Map<number, number>();
  let assets = 0;
  let liabilities = 0;
  let equity = 0;
  let resultOnPl = 0;
  let unclassified = 0;
  const seen = new Set<string>();

  for (const row of rows) {
    const code = pad(row.AccountCode);
    const act = Number(row.ActBal) || 0;
    const close = Number(row.ClosingBal) || 0;
    const cls = map[code];
    const section = cls?.sort != null ? SECTIONS[cls.sort] : undefined;
    if (!section) {
      if (!seen.has(code) && (Math.abs(act) > 0.5 || Math.abs(close) > 0.5)) {
        seen.add(code);
        unclassified += 1;
      }
      continue;
    }
    if (section.kind === "asset") assets += close;
    else if (section.kind === "liab") liabilities += close;
    else if (section.kind === "equity") equity += close;
    else {
      resultOnPl += close;
      const signed = section.kind === "income" ? -act : act;
      pl.set(cls!.sort!, (pl.get(cls!.sort!) || 0) + signed);
    }
  }

  const lines = [...pl.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([sort, amount]) => ({ label: SECTIONS[sort].label, amount }));
  const income = lines.filter((l) => l.label === "Revenue" || l.label === "Other Income").reduce((s, l) => s + l.amount, 0);
  const expense = lines.filter((l) => l.label !== "Revenue" && l.label !== "Other Income").reduce((s, l) => s + l.amount, 0);
  const data: GlMonth = {
    from,
    to,
    generated: stamp,
    pl: lines,
    income,
    expense,
    net: income - expense,
    assets,
    liabilities,
    equity,
    resultOnPl,
    imbalance: assets + liabilities + equity + resultOnPl,
    unclassified,
    rows: rows.length,
  };
  return data;
}

export type GlGroup = { group: string; close: number; accounts: number; top: { name: string; close: number }[] };

let groupCache: { at: number; key: string; data: { to: string; generated: string; groups: GlGroup[] } } | null = null;

/**
 * Closing balances (this month to date) summed by the classification's second level (c2), for the groups asked.
 * Sign as the ledger carries it: assets positive, liabilities negative. Pre-close and unreconciled.
 */
export async function getGlGroups(groups: string[]): Promise<{ to: string; generated: string; groups: GlGroup[] }> {
  const key = groups.join("|");
  if (groupCache && groupCache.key === key && Date.now() - groupCache.at < FRESH_MS) return groupCache.data;
  const { from, to, stamp } = pktParts();
  const map = await accounts();
  const rows = await trialBalance(from, to);
  const by = new Map<string, { close: number; list: { name: string; close: number }[] }>(groups.map((g) => [g, { close: 0, list: [] }]));
  for (const row of rows) {
    const code = pad(row.AccountCode);
    const cls = map[code];
    const bucket = cls?.c2 ? by.get(cls.c2) : undefined;
    if (!bucket) continue;
    const close = Number(row.ClosingBal) || 0;
    bucket.close += close;
    if (Math.abs(close) > 0.5) bucket.list.push({ name: cls!.desc || code, close });
  }
  const data = {
    to,
    generated: stamp,
    groups: groups.map((g) => {
      const b = by.get(g)!;
      return { group: g, close: b.close, accounts: b.list.length, top: b.list.sort((x, y) => Math.abs(y.close) - Math.abs(x.close)).slice(0, 3) };
    }),
  };
  groupCache = { at: Date.now(), key, data };
  return data;
}
