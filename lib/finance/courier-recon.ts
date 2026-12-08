// Courier reconciliation (port of finance-dashboard api/finance/courier_recon.js + api/_lib/courier_ledger.js).
//
// Finance uploads a courier's file (CN + the courier's status, order no, date). Each row is set against GTech's e-com
// delivery challans and posted returns (tblGoodsDeliveryMst, read live), and flagged. Every saved run feeds ONE live
// pending list: the latest file that mentions a CN is the courier's current word on it, judged again against today's
// GTech on every read, so a parcel GTech fixed later clears by itself. Finance can clear an item with a written reason.
//
// The old run summary counted "matched" as "found in GTech", so a run showed 685 rows, 685 matched AND 25 red / 25
// pending (M&P #26): the red rows were found in GTech too. Here the buckets do not overlap:
//   rows = matched (clean) + red + amber + other          (summarise() below; tested)
// and per run, a CN is counted once, by its CURRENT state: clean, pending or resolved (runStatus()).

export const STUCK_DAYS = 15;

export const FLAGS = [
  "return_not_posted", "delivered_but_return_posted", "not_in_gtech", "before_feed", "stuck", "cancelled_not_posted",
  "duplicate_in_file", "status_unknown", "ok_delivered", "ok_returned", "ok_cancelled", "in_transit",
] as const;
export type Flag = (typeof FLAGS)[number];
export const RED: Flag[] = ["return_not_posted", "delivered_but_return_posted", "not_in_gtech"];
export const AMBER: Flag[] = ["stuck", "cancelled_not_posted", "duplicate_in_file"];
export const CLEAN: Flag[] = ["ok_delivered", "ok_returned", "ok_cancelled", "in_transit"];
export const OTHER: Flag[] = ["before_feed", "status_unknown"];
// a problem that stays on the pending list until evidence or a written clear settles it
export const PROBLEM = new Set<Flag>(["return_not_posted", "delivered_but_return_posted", "not_in_gtech", "stuck", "cancelled_not_posted"]);

export const FLAG_LABEL: Record<Flag, string> = {
  return_not_posted: "Courier returned it, no return in GTech",
  delivered_but_return_posted: "Courier delivered it, GTech posted a return",
  not_in_gtech: "CN not found in GTech",
  before_feed: "Dated before the GTech window: not checked",
  stuck: `In transit over ${STUCK_DAYS} days`,
  cancelled_not_posted: "Cancelled by courier, nothing in GTech",
  duplicate_in_file: "Same CN twice in the file",
  status_unknown: "Status wording not recognised",
  ok_delivered: "Delivered, nothing posted: fine",
  ok_returned: "Returned and posted: fine",
  ok_cancelled: "Cancelled on both sides: fine",
  in_transit: "In transit, within time",
};

export type Cat = "delivered" | "returned" | "in_transit" | "cancelled" | "other";

export type Shipment = { dc: string; date: string; order: string; cn: string; courier: string; cancelled: boolean; ret_dc: string; ret_date: string; net: number | null };
export type FileRow = { cn: string; status: string; order: string; date: string };
export type RunLine = {
  i: number; cn: string; status: string; cat: Cat; order: string; date: string; flag: Flag; how: string;
  dc: string; gtech_date: string; gtech_courier: string; days: number | null; ret_dc: string; ret_date: string; courier_mismatch: boolean;
};
export type RunSummary = { rows: number; found: number; matched: number; red: number; amber: number; other: number; counts: Record<string, number>; window: { from: string; to: string } };
export type RunResult = { lines: RunLine[]; gtech_only: Pick<Shipment, "dc" | "date" | "order" | "cn" | "courier" | "ret_dc">[]; courier_blank: Pick<Shipment, "dc" | "date" | "order" | "cn" | "ret_dc">[] };

const s = (v: unknown, max = 120) => String(v ?? "").trim().slice(0, max);
const isDay = (v: unknown) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || "")) && !Number.isNaN(Date.parse(String(v)));
const DAY = 86_400_000;

// GTech writes DOESNOTEXIST on challans with no consignment number yet: a placeholder, not a CN
export const normCn = (v: unknown) => { const c = String(v ?? "").toUpperCase().replace(/[^A-Z0-9]/g, ""); return /^(DOESNOTEXIST|NA|NONE|NULL|NIL|0+)$/.test(c) ? "" : c; };
const cnLoose = (v: unknown) => normCn(v).replace(/^0+/, "");
export const normOrder = (v: unknown) => String(v ?? "").toUpperCase().replace(/\s+/g, "");
export const keyOf = (cn: unknown, order: unknown) => { const k = normCn(cn); if (k) return k; const o = normOrder(order); return o ? "O:" + o : ""; };

const COURIER_ALIAS: Record<string, string> = { postex: "postex", postx: "postex", mp: "mnp", mnp: "mnp", mandp: "mnp", mpcourier: "mnp", mandpcourier: "mnp", muller: "mnp", bluex: "blueex", blueex: "blueex", blue: "blueex", tcs: "tcs", leopard: "leopards", leopards: "leopards", trax: "trax", daewoo: "daewoo", callcourier: "callcourier" };
export function courierKey(name: unknown) {
  const k = String(name ?? "").toLowerCase().replace(/[^a-z]/g, "");
  if (!k) return "";
  if (COURIER_ALIAS[k]) return COURIER_ALIAS[k];
  for (const a of Object.keys(COURIER_ALIAS)) if (k.includes(a)) return COURIER_ALIAS[a];
  return k;
}
export const COURIERS = ["M&P Courier", "blueEX", "PostEX", "TCS", "Leopards", "Trax", "Other"];

// The courier's own words -> a category. Order matters: "returned to shipper", "un-delivered" and "cancelled" all
// contain another category's words.
export function statusCat(raw: unknown): Cat {
  const t = String(raw ?? "").toLowerCase().trim();
  if (!t) return "other";
  if (/cancel|unbooked|not booked|void/.test(t)) return "cancelled";
  if (/return|rto|refus|reject|back to|sent back|shipper/.test(t)) return "returned";
  if (/un-?deliver|not deliver|undeliver|attempt|re-?attempt|pending|in ?transit|transit|out for|booked|picked|arrived|dispatch|hold|on hold|in process|at hub|warehouse|reschedul|en.?route|transferred|at station|departed|forwarded|loaded|in progress|expired|received at|shipment received/.test(t)) return "in_transit";
  if (/deliver|complete|received by|success/.test(t)) return "delivered";
  return "other";
}

export function feedIndex(shipments: Shipment[], links: Record<string, string> = {}) {
  const byCn = new Map<string, Shipment>(), byLoose = new Map<string, Shipment>(), byOrder = new Map<string, Shipment>(), second = new Map<string, Shipment>();
  for (const sh of shipments) {
    const k = normCn(sh.cn); if (k && !byCn.has(k)) byCn.set(k, sh);
    const l = cnLoose(sh.cn); if (l && !byLoose.has(l)) byLoose.set(l, sh);
    const o = normOrder(sh.order); if (o && !byOrder.has(o)) byOrder.set(o, sh);
  }
  for (const [first, cn2] of Object.entries(links)) { const sh = byCn.get(normCn(first)); const c2 = normCn(cn2); if (sh && c2) second.set(c2, sh); }
  return { byCn, byLoose, byOrder, second };
}
type Feed = ReturnType<typeof feedIndex>;

function find(F: Feed, cn: string, order: string): [Shipment | null, string] {
  const k = normCn(cn);
  if (k) {
    if (F.byCn.has(k)) return [F.byCn.get(k)!, "cn"];
    const l = cnLoose(cn); if (l && F.byLoose.has(l)) return [F.byLoose.get(l)!, "cn (leading zeros)"];
    if (F.second.has(k)) return [F.second.get(k)!, "second CN"];
  }
  const o = normOrder(order);
  if (o && F.byOrder.has(o)) return [F.byOrder.get(o)!, "order no"];
  return [null, ""];
}

/** One line's flag against GTech. Same rules for a new run and for the live re-judging of the pending list. */
export function judgeLine(cat: Cat, sh: Shipment | null, date: string, feedFrom: string, today: string): Flag {
  if (!sh) return date && feedFrom && date < feedFrom ? "before_feed" : "not_in_gtech";
  if (cat === "delivered") return sh.ret_dc ? "delivered_but_return_posted" : "ok_delivered";
  if (cat === "returned") return sh.ret_dc ? "ok_returned" : "return_not_posted";
  if (cat === "in_transit") return Math.floor((Date.parse(today) - Date.parse(sh.date)) / DAY) > STUCK_DAYS ? "stuck" : "in_transit";
  if (cat === "cancelled") return sh.cancelled || sh.ret_dc ? "ok_cancelled" : "cancelled_not_posted";
  return "status_unknown";
}

/** Counts a run's lines into buckets that do not overlap: rows = matched + red + amber + other. */
export function summarise(lines: Pick<RunLine, "flag" | "dc">[], window: { from: string; to: string }, gtechOnly = 0, blank = 0): RunSummary {
  const counts: Record<string, number> = {};
  for (const l of lines) counts[l.flag] = (counts[l.flag] || 0) + 1;
  const sum = (fs: Flag[]) => fs.reduce((a, f) => a + (counts[f] || 0), 0);
  counts.not_in_courier_file = gtechOnly;
  counts.courier_blank = blank;
  return {
    rows: lines.length,
    found: lines.filter((l) => l.dc && l.flag !== "duplicate_in_file").length, // found in GTech (may still be red)
    matched: sum(CLEAN),
    red: sum(RED),
    amber: sum(AMBER),
    other: sum(OTHER),
    counts,
    window,
  };
}

/** Pure: same file + same feed -> same answer. */
export function reconcileFile(rows: FileRow[], courier: string, shipments: Shipment[], today: string, feedFrom: string): { summary: RunSummary; result: RunResult } {
  const from0 = feedFrom || shipments.reduce((m, sh) => (sh.date && (!m || sh.date < m) ? sh.date : m), "");
  const key = courierKey(courier);
  const F = feedIndex(shipments);
  const seen = new Set<string>();
  const matchedDc = new Set<string>();
  const dates: string[] = [];
  const lines: RunLine[] = rows.slice(0, 10000).map((r, i) => {
    const cn = s(r.cn, 40), raw = s(r.status, 80), order = normOrder(s(r.order, 40)), date = isDay(r.date) ? r.date : "";
    if (date) dates.push(date);
    const cat = statusCat(raw);
    const [sh, how] = find(F, cn, order);
    const k = normCn(cn);
    const flag: Flag = k && seen.has(k) ? "duplicate_in_file" : judgeLine(cat, sh, date, from0, today);
    if (k) seen.add(k);
    if (sh && flag !== "duplicate_in_file") matchedDc.add(sh.dc);
    const mismatch = !!(sh && key && courierKey(sh.courier) && courierKey(sh.courier) !== key);
    return {
      i: i + 1, cn, status: raw, cat, order: order || (sh ? sh.order : ""), date, flag, how, dc: sh ? sh.dc : "", gtech_date: sh ? sh.date : "",
      gtech_courier: sh ? sh.courier : "", days: sh ? Math.max(0, Math.floor((Date.parse(today) - Date.parse(sh.date)) / DAY)) : null,
      ret_dc: sh ? sh.ret_dc : "", ret_date: sh ? sh.ret_date : "", courier_mismatch: mismatch,
    };
  });
  // GTech side: dispatches with this courier inside the file's dates that the file never mentions (information only:
  // a courier file lists what it settled). 2% trimmed at each end so a few stray old rows do not stretch the window;
  // one day of cushion before (GTech raises the challan the day before the courier books it).
  dates.sort();
  const lo = dates.length ? dates[Math.floor(dates.length * 0.02)] : null;
  const hi = dates.length ? dates[Math.min(dates.length - 1, Math.ceil(dates.length * 0.98) - 1)] : null;
  const from = lo ? new Date(Date.parse(lo) - DAY).toISOString().slice(0, 10) : new Date(Date.parse(today) - 30 * DAY).toISOString().slice(0, 10);
  const to = hi || new Date(Date.parse(today) - 2 * DAY).toISOString().slice(0, 10);
  const gtechOnly: RunResult["gtech_only"] = [], blank: RunResult["courier_blank"] = [];
  for (const sh of shipments) {
    if (sh.cancelled || matchedDc.has(sh.dc) || sh.date < from || sh.date > to) continue;
    const ck = courierKey(sh.courier);
    if (!ck && !/advance|staff/i.test(sh.courier || "")) { if (!sh.courier) blank.push({ dc: sh.dc, date: sh.date, order: sh.order, cn: sh.cn, ret_dc: sh.ret_dc }); continue; }
    if (key && ck === key) gtechOnly.push({ dc: sh.dc, date: sh.date, order: sh.order, cn: sh.cn, courier: sh.courier, ret_dc: sh.ret_dc });
  }
  return { summary: summarise(lines, { from, to }, gtechOnly.length, blank.length), result: { lines, gtech_only: gtechOnly, courier_blank: blank } };
}

// ---------------------------------------------------------------- the pending list

export type RunMeta = { id: number; courier: string; label: string; file_name: string; at: string; recheck_of: number | null; removed: boolean };
export type Clear = { by: string; name: string; at: string; reason: string; problem: string; amount: number | null; awaiting?: boolean; approved?: { by: string; at: string } };
export type ItemStatus = "pending" | "resolved" | "clean";
export type PendingItem = {
  key: string; cn: string; order: string; courier: string; run: number; run_label: string; date: string; cat: Cat;
  orig: Flag; now: Flag; problem: Flag | ""; status: ItemStatus; how: string; amount: number | null; gtech_dc: string;
  cleared: boolean; awaiting: boolean; live: boolean;
};

/**
 * Every CN any kept run mentions, by its CURRENT state. The latest run that mentions a CN is the courier's current word
 * (a run that was re-checked is replaced by its re-check). Removed runs stay: their problems are not dropped silently.
 * shipments = null when GTech could not be read: the flag saved with the run is used and `live` is false.
 * Status: pending (a problem now, not cleared) | resolved (was a problem; GTech fixed it, a later file settled it, or a
 * written clear) | clean (never a problem). A CN is exactly one of these, so a clean row is never also pending.
 */
export function judgeAll(runs: { meta: RunMeta; lines: Pick<RunLine, "cn" | "order" | "cat" | "date" | "flag">[] }[], shipments: Shipment[] | null, feedFrom: string, today: string, clears: Record<string, Clear>): PendingItem[] {
  const supersededBy = new Map<number, number>();
  for (const r of runs) if (r.meta.recheck_of) supersededBy.set(r.meta.recheck_of, r.meta.id);
  const byKey = new Map<string, { run: RunMeta; line: Pick<RunLine, "cn" | "order" | "cat" | "date" | "flag"> }>();
  const everProblem = new Set<string>();
  for (const r of runs.slice().sort((a, b) => a.meta.id - b.meta.id)) {
    if (supersededBy.has(r.meta.id)) continue;
    for (const l of r.lines) {
      if (l.flag === "duplicate_in_file") continue; // the first line of a file speaks for that CN
      const k = keyOf(l.cn, l.order);
      if (!k) continue;
      if (PROBLEM.has(l.flag)) everProblem.add(k);
      byKey.set(k, { run: r.meta, line: l });
    }
  }
  const F = shipments ? feedIndex(shipments) : null;
  const out: PendingItem[] = [];
  for (const [k, { run, line }] of byKey) {
    const [sh] = F ? find(F, k.startsWith("O:") ? "" : k, line.order) : [null];
    const now: Flag = F ? judgeLine(line.cat, sh, line.date, feedFrom, today) : line.flag;
    const was = everProblem.has(k) || PROBLEM.has(line.flag);
    let status: ItemStatus = PROBLEM.has(now) ? "pending" : was ? "resolved" : "clean";
    let how = "";
    if (status === "resolved") how = PROBLEM.has(line.flag) ? "GTech now matches" : "a later courier file settled it";
    const c = clears[k];
    let awaiting = false;
    if (status === "pending" && c) {
      if (c.awaiting) { awaiting = true; how = `cleared by ${c.name || c.by}: ${c.reason} (awaiting approval)`; }
      else { status = "resolved"; how = `cleared by ${c.name || c.by}: ${c.reason}${c.approved ? ` (approved by ${c.approved.by})` : ""}`; }
    }
    const problem: Flag | "" = PROBLEM.has(now) ? now : PROBLEM.has(line.flag) ? line.flag : "";
    out.push({
      key: k, cn: k.startsWith("O:") ? (sh?.cn ?? "") : k, order: sh?.order || line.order || (k.startsWith("O:") ? k.slice(2) : ""), courier: run.courier,
      run: run.id, run_label: run.label || run.file_name, date: line.date, cat: line.cat, orig: line.flag, now, problem, status, how,
      amount: sh?.net ?? null, gtech_dc: sh?.dc ?? "", cleared: !!c && !awaiting && status === "resolved", awaiting, live: !!F,
    });
  }
  return out;
}

export type RunStatus = { current: number; clean: number; pending: number; pending_amt: number; no_amount: number; resolved: number };
/** Per run: the CNs this run is the current word on, each counted once by its current state. */
export function runStatus(items: PendingItem[]): Map<number, RunStatus> {
  const t = new Map<number, RunStatus>();
  for (const it of items) {
    const x = t.get(it.run) || { current: 0, clean: 0, pending: 0, pending_amt: 0, no_amount: 0, resolved: 0 };
    x.current++;
    if (it.status === "pending") { x.pending++; x.pending_amt += it.amount || 0; if (it.amount == null) x.no_amount++; }
    else if (it.status === "resolved") x.resolved++;
    else x.clean++;
    t.set(it.run, x);
  }
  return t;
}

// A hand clear of "courier delivered it, GTech posted a return" over Rs 10,000 in total (or with a parcel of unknown
// value) waits for the finance head's approval (Ata 2026-12-03). Everything else: a written reason.
export const APPROVAL_PROBLEM: Flag = "delivered_but_return_posted";
export const APPROVAL_OVER = 10_000;
export function needsApproval(items: Pick<PendingItem, "now" | "amount">[]) {
  const big = items.filter((it) => it.now === APPROVAL_PROBLEM);
  return big.length > 0 && (big.some((it) => it.amount == null) || big.reduce((a, it) => a + (it.amount || 0), 0) > APPROVAL_OVER);
}

export type CourierCols = { cn: number; status: number; order: number; date: number };

/** The courier file's columns from its header row (the old upload screen's guesses). -1 = not present. */
export function guessCourierCols(header: string[]): CourierCols {
  const h = header.map((x) => String(x ?? "").toLowerCase().trim());
  const find = (res: RegExp[], not: number[] = []) => { for (const re of res) { const i = h.findIndex((x, j) => !not.includes(j) && re.test(x)); if (i >= 0) return i; } return -1; };
  const cn = find([/^cn$/, /^cn ?(no|number|#)/, /consignment/, /tracking ?(no|number|id|#)?$/, /^awb/, /airway/, /waybill/, /\bcn\b/, /tracking/]);
  const status = find([/^status$/, /delivery status/, /current status/, /last status/, /status/, /remarks/], [cn]);
  const order = find([/order ?(no|number|id|ref|#)?$/, /merchant ?ref/, /customer ?ref/, /^ref/, /reference/, /invoice/, /order/], [cn, status]);
  const date = find([/book(ing)? ?date/, /booked/, /dispatch ?date/, /pickup ?date/, /^date$/, /created/, /date/], [cn, status, order]);
  return { cn, status, order, date };
}

/** The header row: the first of the top 20 rows where a CN (or order no) column and a status column are found. */
export function findCourierHeader(rows: string[][]): number {
  for (let i = 0; i < Math.min(rows.length, 20); i++) {
    const c = guessCourierCols(rows[i]);
    if ((c.cn >= 0 || c.order >= 0) && c.status >= 0) return i;
  }
  return -1;
}

const toDay = (v: string) => {
  let m = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/); if (m) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  m = v.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})/); if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  m = v.match(/^(\d{1,2})[ -]([A-Za-z]{3})[a-z]*[ ,-]+(\d{2,4})/);
  if (m) { const mo = "janfebmaraprmayjunjulaugsepoctnovdec".indexOf(m[2].toLowerCase()) / 3 + 1; if (mo >= 1) return `${m[3].length === 2 ? "20" + m[3] : m[3]}-${String(mo).padStart(2, "0")}-${m[1].padStart(2, "0")}`; }
  return "";
};

/**
 * Reads a courier file (header row within the top rows; CN or order no column and a status column needed).
 * `override` replaces guessed columns (the upload screen lets finance pick them).
 */
export function parseCourierFile(rows: string[][], override: Partial<CourierCols> = {}): { rows: FileRow[]; error: string; cols: CourierCols | null; header: string[] } {
  if (rows.length < 2) return { rows: [], error: "Paste the header row and at least one line.", cols: null, header: [] };
  let hi = findCourierHeader(rows);
  if (hi < 0) hi = 0;
  const header = rows[hi].map((x) => String(x ?? ""));
  const cols = { ...guessCourierCols(header), ...override };
  if ((cols.cn < 0 && cols.order < 0) || cols.status < 0) return { rows: [], error: "The header needs a CN (or order no) column and a status column.", cols, header };
  const g = (r: string[], i: number) => (i >= 0 && i < r.length ? String(r[i] ?? "").trim() : "");
  const out: FileRow[] = [];
  for (const r of rows.slice(hi + 1)) {
    const x = { cn: g(r, cols.cn), status: g(r, cols.status), order: g(r, cols.order), date: toDay(g(r, cols.date)) };
    if (!x.cn && !x.order) continue;
    out.push({ ...x, date: isDay(x.date) ? x.date : "" });
  }
  return out.length ? { rows: out, error: "", cols, header } : { rows: [], error: "No rows with a CN (or order number).", cols, header };
}

/** The courier a file is from, by its name and header words. "" when unsure. */
export function guessCourier(name: string, header: string[] = []): string {
  const t = (header.join(" ") + " " + name).toLowerCase();
  if (/post ?ex/.test(t)) return "PostEX";
  if (/m ?& ?p|\bmnp\b|muller/.test(t)) return "M&P Courier";
  if (/blue ?ex/.test(t)) return "blueEX";
  if (/\btcs\b/.test(t)) return "TCS";
  if (/leopard/.test(t)) return "Leopards";
  if (/\btrax\b/.test(t)) return "Trax";
  return "";
}

/** The four columns the server needs, as CSV (the upload screen sends only these). */
export function courierCsv(rows: FileRow[]): string {
  const q = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  return ["CN,Status,Order No,Booking Date", ...rows.map((r) => [r.cn, r.status, r.order, r.date].map(q).join(","))].join("\n");
}

// ---------------------------------------------------------------- runs saved by the old dashboard

export type OldRun = {
  id?: unknown; courier?: unknown; label?: unknown; file_name?: unknown; by?: unknown; by_name?: unknown; at?: unknown; recheck_of?: unknown;
  removed?: { by?: string; name?: string; at?: string; reason?: string } | null;
  summary?: { window?: { from: string; to: string } };
  result?: { lines?: Partial<RunLine>[]; gtech_only?: RunResult["gtech_only"]; courier_blank?: RunResult["courier_blank"]; window?: { from: string; to: string } };
};

/**
 * An old run as it is kept here. The lines are the old judgement, unchanged; the summary is counted again with
 * summarise(), so "matched" means clean rows only (the old file counted every row found in GTech as matched, which is
 * how M&P #26 showed 685 of 685 matched AND 25 red).
 */
export function fromOldRun(o: OldRun): { summary: RunSummary; result: RunResult } {
  const lines: RunLine[] = (o.result?.lines || []).map((l, i) => ({
    i: Number(l.i) || i + 1, cn: s(l.cn, 40), status: s(l.status, 80), cat: (["delivered", "returned", "in_transit", "cancelled", "other"].includes(String(l.cat)) ? l.cat : statusCat(l.status)) as Cat,
    order: s(l.order, 40), date: isDay(l.date) ? String(l.date) : "", flag: (FLAGS as readonly string[]).includes(String(l.flag)) ? (l.flag as Flag) : "status_unknown", how: s(l.how, 40),
    dc: s(l.dc, 40), gtech_date: s(l.gtech_date, 10), gtech_courier: s(l.gtech_courier, 60), days: l.days == null ? null : Number(l.days) || 0,
    ret_dc: s(l.ret_dc, 40), ret_date: s(l.ret_date, 10), courier_mismatch: !!l.courier_mismatch,
  }));
  const gtech_only = Array.isArray(o.result?.gtech_only) ? o.result!.gtech_only! : [];
  const courier_blank = Array.isArray(o.result?.courier_blank) ? o.result!.courier_blank! : [];
  const window = o.result?.window || o.summary?.window || { from: "", to: "" };
  return { summary: summarise(lines, window, gtech_only.length, courier_blank.length), result: { lines, gtech_only, courier_blank } };
}
