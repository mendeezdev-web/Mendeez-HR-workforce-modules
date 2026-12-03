import { shopByCode } from "@/lib/shops";
import { getStiClosed } from "@/lib/live/sti-closed-feed";
import { getAirRows } from "@/lib/live/warehouse-air";

/** both sides of the STI story now come from GTech: the in-air feed and the closed-receipt feed */
const FRESH_MS = 60_000;
const DIRS = ["both", "in", "out"] as const;
const PERIODS = ["this", "last", "90"] as const;

export const TRANSFER_DIRS = DIRS;
export const TRANSFER_PERIODS = PERIODS;
export const DIR_LABEL: Record<(typeof DIRS)[number], string> = { both: "Both", in: "Coming in", out: "Sent out" };
export const PERIOD_LABEL: Record<(typeof PERIODS)[number], string> = { this: "This month", last: "Last month", "90": "Last 90 days" };

type Air = { issue: string; date: string; age: number; from: string; to: string; fromCode: string; toCode: string; units: number; flag: "stuck" | "watch" | "transit"; dir: "in" | "out" };
type Line = { design: string; name: string; colour: string; size: string; sent: number; got: number };
type Closed = { issue: string; issueDate: string; from: string; to: string; fromCode: string; toCode: string; issued: number; received: number; diff: number; receipt: string; receipts: number; receivedOn: string; days: number | null; by: string; remarks: string; lines: Line[]; dir: "in" | "out" };

type Pack = { at: number; airSaved: string; closedSaved: string; lookback: number; air: Omit<Air, "age" | "flag" | "dir">[]; closed: Omit<Closed, "dir">[] };
let cache: Pack | null = null;

function text(value: unknown, max = 80) {
  const raw = String(value ?? "").replace(/\s+/g, " ").trim();
  return raw.includes("@") ? "" : raw.slice(0, max);
}

function num(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n) : 0;
}

function pktToday() {
  return new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 10);
}

function ageDays(date: string, today: string) {
  const issued = Date.parse(date.slice(0, 10) + "T00:00:00Z");
  const now = Date.parse(today + "T00:00:00Z");
  if (!Number.isFinite(issued) || !Number.isFinite(now)) return 0;
  return Math.max(0, Math.round((now - issued) / 86400000));
}

function place(code: string, fallback: string) {
  return shopByCode(code)?.name || fallback || code;
}

async function load(): Promise<Pack | null> {
  if (cache && Date.now() - cache.at < FRESH_MS) return cache;
  const airFile = await getAirRows();
  const closedFile = await getStiClosed();
  if (!airFile.rows.length && !closedFile.items.length) return null;
  const air = airFile.rows.map((row) => ({
    issue: text(row.issue, 30),
    date: text(row.date, 10),
    fromCode: text(row.fromCode, 20),
    toCode: text(row.toCode, 20),
    from: place(text(row.fromCode, 20), text(row.from)),
    to: place(text(row.toCode, 20), text(row.to)),
    units: num(row.units),
  }));
  const closed = closedFile.items.map((row) => ({
    issue: text(row.issue_no, 30),
    issueDate: text(row.issue_date, 10),
    fromCode: text(row.from_code, 20),
    toCode: text(row.to_code, 20),
    from: place(text(row.from_code, 20), text(row.from_name)),
    to: place(text(row.to_code, 20), text(row.to_name)),
    issued: num(row.issued),
    received: num(row.received),
    diff: num(row.received) - num(row.issued),
    receipt: text(row.receive_no, 30),
    receipts: num(row.receipts),
    receivedOn: text(row.receive_date, 10),
    days: row.days == null ? null : num(row.days),
    by: text(row.issued_by, 40),
    remarks: text(row.remarks, 160),
    lines: row.lines.map((line) => ({ design: text(line.design, 40), name: text(line.item, 80), colour: text(line.colour, 40), size: text(line.size, 20), sent: num(line.sent), got: num(line.got) })),
  }));
  cache = { at: Date.now(), airSaved: airFile.refreshed, closedSaved: closedFile.refreshed_at, lookback: closedFile.lookback_days || 90, air, closed };
  return cache;
}

function range(period: (typeof PERIODS)[number], today: string) {
  const [year, month] = today.split("-").map(Number);
  if (period === "last") {
    const from = new Date(Date.UTC(year, month - 2, 1)).toISOString().slice(0, 10);
    const to = new Date(Date.UTC(year, month - 1, 0)).toISOString().slice(0, 10);
    return { from, to };
  }
  if (period === "90") {
    const from = new Date(Date.parse(today + "T00:00:00Z") - 89 * 86400000).toISOString().slice(0, 10);
    return { from, to: today };
  }
  return { from: today.slice(0, 7) + "-01", to: today };
}

export function transferHref(code: string, next: { dir?: string; period?: string }) {
  const params = new URLSearchParams();
  params.set("shop", code);
  if (next.dir && next.dir !== "both") params.set("dir", next.dir);
  if (next.period && next.period !== "this") params.set("period", next.period);
  return `/outlets/transfers?${params.toString()}`;
}

export async function getOutletTransfers(code: string, raw: { dir?: string; period?: string }) {
  const dir = (DIRS as readonly string[]).includes(raw.dir || "") ? raw.dir as (typeof DIRS)[number] : "both";
  const period = (PERIODS as readonly string[]).includes(raw.period || "") ? raw.period as (typeof PERIODS)[number] : "this";
  const today = pktToday();
  const empty = { dir, period, from: "", to: "", today, airSaved: "", closedSaved: "", lookback: 90, error: "", air: [] as Air[], closed: [] as Closed[], airPieces: 0, stuck: 0, watch: 0, issued: 0, received: 0, short: 0, over: 0, avgDays: 0, longest: 0 };
  const pack = await load();
  if (!pack) return { ...empty, error: "The transfer list is not on this server." };
  const span = range(period, today);
  const side = (fromCode: string, toCode: string) => (dir === "in" ? toCode === code : dir === "out" ? fromCode === code : fromCode === code || toCode === code);
  const air = pack.air
    .filter((row) => side(row.fromCode, row.toCode))
    .map((row) => {
      const age = ageDays(row.date, today);
      return { ...row, age, dir: row.toCode === code ? "in" as const : "out" as const, flag: age >= 15 ? "stuck" as const : age >= 4 ? "watch" as const : "transit" as const };
    })
    .sort((a, b) => b.age - a.age || a.issue.localeCompare(b.issue));
  const closed = pack.closed
    .filter((row) => side(row.fromCode, row.toCode) && row.receivedOn >= span.from && row.receivedOn <= span.to)
    .map((row) => ({ ...row, dir: row.toCode === code ? "in" as const : "out" as const }))
    .sort((a, b) => b.receivedOn.localeCompare(a.receivedOn) || b.issue.localeCompare(a.issue));
  let issued = 0;
  let received = 0;
  let short = 0;
  let over = 0;
  let daySum = 0;
  let dayN = 0;
  let longest = 0;
  for (const row of closed) {
    issued += row.issued;
    received += row.received;
    if (row.received < row.issued) short += 1;
    if (row.received > row.issued) over += 1;
    if (row.days != null) { daySum += row.days; dayN += 1; if (row.days > longest) longest = row.days; }
  }
  return {
    ...empty,
    from: span.from,
    to: span.to,
    airSaved: pack.airSaved,
    closedSaved: pack.closedSaved,
    lookback: pack.lookback,
    air,
    closed,
    airPieces: air.reduce((sum, row) => sum + row.units, 0),
    stuck: air.filter((row) => row.flag === "stuck").length,
    watch: air.filter((row) => row.flag === "watch").length,
    issued,
    received,
    short,
    over,
    avgDays: dayN ? Math.round((daySum / dayN) * 10) / 10 : 0,
    longest,
  };
}
