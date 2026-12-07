import { readAppConfigRow } from "@/lib/live/app-config";
import { getTransportFeed } from "@/lib/live/transport-moves-feed";
import { listTransportTrips } from "@/lib/records/transport";
import { listTransportBills } from "@/lib/records/transport-bills";
import { pktToday } from "@/lib/services/dates";

/** The logged trips, the rate card and the vendor bills come from Supabase; the gate passes are live. A read that fails is
 *  named on the page. It is never shown as an empty list. */
const FRESH_MS = 60_000;
const VIEWS = ["track", "logged", "bill"] as const;
const STATUSES = ["", "in transit", "partly received", "received", "dispatched"] as const;
const KINDS = ["", "shop", "production", "manual"] as const;

/** Drops the cached pack so the next read shows a trip saved or removed just now. */
export function forgetTransport() {
  cache = null;
}

export const TRANSPORT_VIEWS = VIEWS;
export const TRANSPORT_STATUSES = STATUSES;
export const TRANSPORT_KINDS = KINDS;
export const TRANSPORT_VIEW_LABEL: Record<(typeof VIEWS)[number], string> = { track: "Gate passes", logged: "Logged trips", bill: "Bill check" };
export const TRANSPORT_STATUS_LABEL: Record<(typeof STATUSES)[number], string> = { "": "All statuses", "in transit": "In transit", "partly received": "Partly received", received: "Received", dispatched: "Dispatched" };
export const TRANSPORT_KIND_LABEL: Record<string, string> = { "": "All loads", shop: "To a shop", production: "CMT unit", manual: "Manual", other: "Other", sti: "STI only" };
export const TRANSPORT_LINE_LABEL: Record<string, string> = { matched: "Matched", "rate-diff": "Above the logged charge", duplicate: "Duplicate", unknown: "No trip found" };
export const TRANSPORT_BILL_LABEL: Record<string, string> = { draft: "Draft", verified: "Verified", disputed: "Disputed", paid: "Paid" };

type Raw = Record<string, unknown>;
type Sti = { issue: string; date: string; from: string; to: string; units: number; received: string; receipt: string; status: string };
type Move = {
  gp: string; date: string; type: string; kind: string; carrier: string; vehicle: string; driver: string;
  destination: string; client: string; remarks: string; description: string; pcs: number; cartons: number; units: number;
  status: string; received: string; days: number; expected: string; by: string; stis: Sti[]; keys: string[];
};
type Loose = { issue: string; date: string; from: string; to: string; units: number; received: string; vehicle: string; driver: string };
type Entry = { id: number; date: string; pickup: string; destination: string; goods: string; kind: string; gp: string; charges: number; vehicle: string; remarks: string; by: string };
type Rate = { destination: string; rate: number };
type Trip = { id: string; date: string; destination: string; keys: string[]; groupKeys: string[]; gps: string[]; entries: number[]; stis: string[]; origins: string[]; pcs: number; charges: number; kinds: string[]; billed: { bill: string; amount: number; status: string }[] };
type Line = { n: number; date: string; destination: string; amount: number; ref: string; note: string; status: string; how: string; trip: string; gps: string[]; entries: number[]; expected: number | null; from: string; hint: string };
type Bill = { id: string; month: string; vendor: string; no: string; date: string; total: number; note: string; status: string; lines: number; linesTotal: number; ties: boolean; matched: number; issues: number; pending: number; payable: number; logged: number; results: Line[]; waiting: { date: string; destination: string; refs: string }[]; paidOn: string; paidAmount: number | null; paidRef: string; statusBy: string; statusAt: string; statusNote: string };
type Pack = { at: number; generated: string; window: number; moves: Move[]; loose: Loose[]; entries: Entry[]; rates: Rate[]; rateAt: string; bills: Raw[]; storeErrors: string[] };
let cache: Pack | null = null;


function text(value: unknown, max = 120) {
  const raw = String(value ?? "").replace(/\s+/g, " ").trim();
  if (raw.includes("@")) return "";
  const digits = raw.replace(/\D/g, "");
  if (digits.length >= 10 && digits.length <= 15 && digits.length >= raw.replace(/[\s+-]/g, "").length) return "";
  return raw.replace(/\b(?:\+?92|0)3\d{2}[\s-]?\d{7}\b/g, "").replace(/\s+/g, " ").trim().slice(0, max);
}

function num(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function age(from: string, to: string) {
  const start = Date.parse(from.slice(0, 10) + "T00:00:00Z");
  const end = Date.parse(to.slice(0, 10) + "T00:00:00Z");
  if (!Number.isFinite(start) || !Number.isFinite(end)) return 0;
  return Math.max(0, Math.round((end - start) / 86400000));
}

function key(value: unknown) {
  return String(value || "").toLowerCase().replace(/mendeez/g, "").replace(/[^a-z0-9]/g, "");
}

function keysOverlap(a: string, b: string) {
  if (!a || !b) return false;
  if (a === b) return true;
  const short = a.length < b.length ? a : b;
  const long = a.length < b.length ? b : a;
  if (short.length < 3) return false;
  if (long.startsWith(short)) return true;
  return short.length >= 5 && long.includes(short);
}

function lcs(a: string, b: string) {
  let best = 0;
  const prev = new Array(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i++) {
    let diag = 0;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = a[i - 1] === b[j - 1] ? diag + 1 : 0;
      if (prev[j] > best) best = prev[j];
      diag = tmp;
    }
  }
  return best;
}

function gpVariants(gp: string) {
  const upper = String(gp || "").toUpperCase().replace(/\s+/g, "");
  const out = new Set([upper]);
  const match = upper.match(/(\d+)$/);
  if (match) out.add(String(parseInt(match[1], 10)));
  return [...out];
}

function isDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value));
}

async function load(): Promise<Pack | null> {
  if (cache && Date.now() - cache.at < FRESH_MS) return cache;
  try {
    const feed = await getTransportFeed();
    const today = pktToday();
    const moves = (Array.isArray(feed.moves) ? feed.moves as Raw[] : []).map((row) => {
      const date = text(row.date, 10);
      const received = text(row.received_on, 10);
      const status = text(row.status, 30);
      const stis = (Array.isArray(row.stis) ? row.stis as Raw[] : []).map((item) => ({
        issue: text(item.issue_no, 30),
        date: text(item.issue_date, 10),
        from: text(item.from, 60),
        to: text(item.to, 60),
        units: Math.round(num(item.units)),
        received: text(item.received, 10),
        receipt: text(item.receive_no, 30),
        status: text(item.status, 30),
      }));
      const keys = new Set<string>();
      for (const value of [row.destination, row.client_name, row.remarks]) {
        const next = key(value);
        if (next.length >= 3) keys.add(next);
      }
      for (const item of stis) {
        const next = key(item.to);
        if (next.length >= 3) keys.add(next);
      }
      return {
        gp: text(row.gp_no, 30),
        date,
        type: text(row.type, 40),
        kind: text(row.kind, 20),
        carrier: text(row.carrier, 60),
        vehicle: text(row.vehicle, 40),
        driver: text(row.driver, 40),
        destination: text(row.destination, 80),
        client: text(row.client_name, 80),
        remarks: text(row.remarks, 160),
        description: text(row.description, 160),
        pcs: Math.round(num(row.pcs)),
        cartons: Math.round(num(row.cartons)),
        units: Math.round(num(row.units)),
        status,
        received,
        days: age(date, status === "received" && received ? received : today),
        expected: text(row.expected, 10),
        by: text(row.by, 40),
        stis,
        keys: [...keys],
      };
    });
    const loose = (Array.isArray(feed.stis_without_gatepass) ? feed.stis_without_gatepass as Raw[] : []).map((row) => ({
      issue: text(row.issue_no, 30),
      date: text(row.issue_date, 10),
      from: text(row.from, 60),
      to: text(row.to, 60),
      units: Math.round(num(row.units)),
      received: text(row.received, 10),
      vehicle: text(row.vehicle, 40),
      driver: text(row.driver, 40),
    }));
    let entries: Entry[] = [];
    let rates: Rate[] = [];
    let rateAt = "";
    let bills: Raw[] = [];
    const storeErrors: string[] = [];
    try {
      const book: Record<string, unknown> = { entries: await listTransportTrips() };
      entries = (Array.isArray(book.entries) ? book.entries as Raw[] : []).filter((row) => !row.deleted).map((row) => ({
        id: Math.round(num(row.id)),
        date: text(row.date, 10),
        pickup: text(row.pickup, 80),
        destination: text(row.destination, 80),
        goods: text(row.goods, 160),
        kind: text(row.kind, 20),
        gp: text(row.gp_ref, 40).toUpperCase(),
        charges: Math.max(0, Math.round(num(row.charges))),
        vehicle: text(row.vehicle, 60),
        remarks: text(row.remarks, 160),
        by: text(row.by_name, 40),
      }));
    } catch { entries = []; storeErrors.push("logged trips"); }
    try {
      const row = await readAppConfigRow<Raw>("transport_rates");
      const book: Raw = row?.value ?? {};
      rates = (Array.isArray(book.rates) ? book.rates as Raw[] : []).map((item) => ({ destination: text(item.destination, 80), rate: Math.max(0, Math.round(num(item.rate))) })).filter((item) => item.destination);
      rateAt = text(book.updated_at, 10);
    } catch { rates = []; storeErrors.push("rate card"); }
    try {
      bills = await listTransportBills();
    } catch { bills = []; storeErrors.push("vendor bills"); }
    cache = { at: Date.now(), generated: text(feed.generated, 16), window: Math.round(num(feed.window_days)) || 120, moves, loose, entries, rates, rateAt, bills, storeErrors };
    return cache;
  } catch {
    return null;
  }
}

function groupKey(row: Move) {
  return key(row.client) || key(row.destination) || key(row.remarks) || "unknown";
}

function tripsFor(month: string, pack: Pack): Trip[] {
  const groups = new Map<string, Trip & { kindSet: Set<string> }>();
  const put = (date: string, label: string, group: string, match: string[], fill: (row: Trip & { kindSet: Set<string> }) => void) => {
    const id = `${date}|${group}`;
    let row = groups.get(id);
    if (!row) {
      row = { id, date, destination: label || group, keys: [], groupKeys: [group], gps: [], entries: [], stis: [], origins: [], pcs: 0, charges: 0, kinds: [], billed: [], kindSet: new Set() };
      groups.set(id, row);
    }
    for (const value of [group, ...match]) if (value && !row.keys.includes(value)) row.keys.push(value);
    fill(row);
  };
  const gpTrip = new Map<string, string>();
  for (const row of pack.moves) {
    if (row.date.slice(0, 7) !== month) continue;
    const group = groupKey(row);
    gpTrip.set(row.gp, group);
    put(row.date, row.client || row.destination || row.remarks, group, row.keys, (trip) => {
      trip.gps.push(row.gp);
      trip.pcs += row.pcs;
      trip.kindSet.add(row.kind || "other");
    });
  }
  for (const row of pack.entries) {
    if (row.date.slice(0, 7) !== month) continue;
    const candidates = row.gp ? pack.moves.filter((move) => gpVariants(move.gp).some((value) => gpVariants(row.gp).includes(value))) : [];
    const gate = candidates.find((move) => move.date === row.date) || candidates[0] || null;
    const group = gate && gate.date === row.date && gpTrip.has(gate.gp) ? gpTrip.get(gate.gp) || "" : key(row.destination) || "unknown";
    put(row.date, gate ? gate.client || gate.destination : row.destination, group, [key(row.destination)].filter(Boolean), (trip) => {
      trip.entries.push(row.id);
      trip.charges += row.charges;
      trip.kindSet.add(row.kind || "other");
    });
  }
  for (const row of pack.loose) {
    if (row.date.slice(0, 7) !== month) continue;
    const from = key(row.from);
    const to = key(row.to);
    if (!to) continue;
    put(row.date, `${row.from || "?"} → ${row.to}`, `${from}>${to}`, [to], (trip) => {
      trip.stis.push(row.issue);
      trip.pcs += row.units;
      if (row.from && !trip.origins.includes(row.from)) trip.origins.push(row.from);
      trip.kindSet.add("sti");
    });
  }
  return [...groups.values()].map((row) => {
    const { kindSet, ...rest } = row;
    return { ...rest, kinds: [...kindSet] };
  }).sort((a, b) => a.date.localeCompare(b.date) || a.destination.localeCompare(b.destination));
}

function checkBill(bill: Raw, trips: Trip[], rates: Rate[]): Bill {
  const byGp = new Map<string, Trip[]>();
  for (const trip of trips) for (const gp of trip.gps) for (const value of gpVariants(gp)) {
    if (!byGp.has(value)) byGp.set(value, []);
    byGp.get(value)?.push(trip);
  }
  const byEntry = new Map<string, Trip>();
  for (const trip of trips) for (const id of trip.entries) byEntry.set(String(id), trip);
  const rateFor = (keys: string[]) => {
    for (const rate of rates) {
      const name = key(rate.destination);
      if (keys.some((item) => keysOverlap(item, name))) return rate.rate;
    }
    return null;
  };
  const used = new Map<string, number>();
  const lines = (Array.isArray(bill.lines) ? bill.lines as Raw[] : []).map((raw, index) => {
    const line = { n: index + 1, date: text(raw.date, 10), destination: text(raw.destination, 80), amount: num(raw.amount), ref: text(raw.ref, 40), note: text(raw.note, 160), status: "unknown", how: "", trip: "", gps: [] as string[], entries: [] as number[], expected: null as number | null, from: "", hint: "" };
    let trip: Trip | null = null;
    const ref = line.ref.toUpperCase().replace(/\s+/g, "");
    const entryMatch = ref.match(/^(?:E|M|ENTRY|#)-?(\d+)$/);
    if (ref && byGp.has(ref)) {
      const found = byGp.get(ref) || [];
      trip = found.length === 1 ? found[0] : found.find((item) => item.date === line.date) || found[0];
      line.how = "gate pass";
    } else if (entryMatch && byEntry.has(entryMatch[1])) {
      trip = byEntry.get(entryMatch[1]) || null;
      line.how = "manual entry";
    }
    if (!trip && isDate(line.date)) {
      const name = key(line.destination);
      const rank = (item: Trip) => {
        let best = 0;
        for (const value of item.keys) {
          if (value === name) best = Math.max(best, 3);
          else if (value.startsWith(name) || name.startsWith(value)) best = Math.max(best, 2);
          else if (keysOverlap(value, name)) best = Math.max(best, 1);
        }
        return best;
      };
      const score = (item: Trip) => rank(item) * 10 + (item.groupKeys.some((value) => value.includes(">") && lcs(name, value.split(">")[0]) >= 5) ? 5 : 0) + (item.gps.length || item.entries.length ? 1 : 0);
      const found = trips.filter((item) => item.date === line.date && name && rank(item) > 0).sort((a, b) => score(b) - score(a));
      if (found.length) {
        trip = found.find((item) => !used.has(item.id)) || found[0];
        line.how = "date + destination";
      }
    }
    if (trip) {
      if (used.has(trip.id)) {
        line.status = "duplicate";
        line.hint = `same trip as line ${(used.get(trip.id) || 0) + 1}`;
      } else {
        used.set(trip.id, index);
        const rate = rateFor(trip.keys);
        if (rate != null) { line.expected = rate; line.from = "rate card"; }
        else if (trip.charges > 0) { line.expected = trip.charges; line.from = "logged"; }
        if (line.expected != null && Math.round(line.amount) > Math.round(line.expected)) {
          line.status = "rate-diff";
          line.hint = `${line.from} ${line.expected}`;
        } else line.status = "matched";
        if (!trip.gps.length && !trip.entries.length) {
          line.how = "STI without gate pass";
          line.hint = `${line.hint ? line.hint + " · " : ""}no gate pass: confirm the transporter carried it`;
        }
      }
      line.trip = trip.id;
      line.gps = trip.gps;
      line.entries = trip.entries;
    } else if (isDate(line.date)) {
      const near = trips.filter((item) => Math.abs(Date.parse(item.date) - Date.parse(line.date)) <= 2 * 86400000 && key(line.destination) && item.keys.some((value) => keysOverlap(value, key(line.destination))));
      line.hint = near.length ? "a nearby day has a trip to that place" : trips.some((item) => item.date === line.date) ? "no trip to that destination that day" : "nothing moved that day";
    } else line.hint = "The date is missing.";
    return line;
  });
  const sum = (rows: Line[]) => rows.reduce((total, row) => total + row.amount, 0);
  const matched = lines.filter((row) => row.status === "matched");
  const dups = lines.filter((row) => row.status === "duplicate");
  const unknown = lines.filter((row) => row.status === "unknown");
  const over = lines.filter((row) => row.status === "rate-diff");
  const pending = trips.filter((trip) => !used.has(trip.id));
  const linesTotal = sum(lines);
  const total = Math.round(num(bill.total));
  return {
    id: text(bill.id, 40),
    month: text(bill.month, 7),
    vendor: text(bill.vendor, 80),
    no: text(bill.bill_no, 40),
    date: text(bill.bill_date, 10),
    total,
    note: text(bill.note, 160),
    status: text(bill.status, 20),
    lines: lines.length,
    linesTotal,
    ties: Math.round(linesTotal) === total,
    matched: matched.length,
    issues: dups.length + unknown.length + over.length,
    pending: pending.length,
    payable: matched.reduce((total, row) => total + row.amount, 0) + over.reduce((total, row) => total + Math.min(row.amount, row.expected || 0), 0),
    logged: trips.reduce((total, trip) => total + trip.charges, 0),
    results: lines,
    waiting: pending.map((trip) => ({ date: trip.date, destination: trip.destination, refs: [...trip.gps, ...trip.stis, ...trip.entries.map((id) => `E-${id}`)].join(", ") })),
    paidOn: text(bill.paid_on, 10),
    paidAmount: bill.paid_amount == null ? null : Math.round(num(bill.paid_amount)),
    paidRef: text(bill.paid_ref, 60),
    statusBy: text(bill.status_by, 120),
    statusAt: text(bill.status_at, 30),
    statusNote: text(bill.status_note, 300),
  };
}

export function transportHref(next: { month?: string; view?: string; status?: string; kind?: string; q?: string }) {
  const params = new URLSearchParams();
  const current = pktToday().slice(0, 7);
  if (next.month && next.month !== current) params.set("month", next.month);
  if (next.view && next.view !== "track") params.set("view", next.view);
  if (next.status) params.set("status", next.status);
  if (next.kind) params.set("kind", next.kind);
  if (next.q) params.set("q", next.q);
  const query = params.toString();
  return query ? `/warehouse/transport?${query}` : "/warehouse/transport";
}

export async function getWarehouseTransport(raw: { month?: string; view?: string; status?: string; kind?: string; q?: string }) {
  const today = pktToday();
  const current = today.slice(0, 7);
  const view = (VIEWS as readonly string[]).includes(raw.view || "") ? raw.view as (typeof VIEWS)[number] : "track";
  const status = (STATUSES as readonly string[]).includes(raw.status || "") ? String(raw.status || "") : "";
  const kind = (KINDS as readonly string[]).includes(raw.kind || "") ? String(raw.kind || "") : "";
  const q = text(raw.q, 80).toLowerCase();
  const empty = { view, month: current, status, kind, q, today, generated: "", window: 120, error: "", passes30: 0, trips30: 0, shops30: 0, units30: 0, pieces30: 0, transit: 0, transitPieces: 0, late: 0, received30: 0, avgDays: 0, months: [current], monthPasses: 0, monthOpen: 0, monthPieces: 0, moves: [] as Move[], loose: [] as Loose[], entries: [] as Entry[], trips: [] as Trip[], bills: [] as Bill[], rates: [] as Rate[], rateAt: "", loggedCharges: 0 };
  const pack = await load();
  if (!pack) return { ...empty, error: "The transport list is not on this server." };
  const months = new Set<string>([current]);
  for (const row of pack.moves) if (row.date) months.add(row.date.slice(0, 7));
  for (const row of pack.entries) if (row.date) months.add(row.date.slice(0, 7));
  for (const row of pack.bills) if (row.month) months.add(text(row.month, 7));
  const month = /^\d{4}-\d{2}$/.test(String(raw.month || "")) ? String(raw.month) : current;
  const since = new Date(Date.parse(today + "T00:00:00Z") - 30 * 86400000).toISOString().slice(0, 10);
  const recent = pack.moves.filter((row) => row.date >= since);
  const tripKeys = new Set(recent.map((row) => `${row.date}|${key(row.destination)}`));
  const open = pack.moves.filter((row) => row.status === "in transit" || row.status === "partly received");
  const received = recent.filter((row) => row.status === "received");
  const trips = tripsFor(month, pack);
  const bills = pack.bills.map((bill) => checkBill(bill, tripsFor(text(bill.month, 7), pack), pack.rates));
  const monthBills = bills.filter((bill) => bill.month === month);
  for (const trip of trips) {
    trip.billed = monthBills.flatMap((bill) => bill.results.filter((line) => line.trip === trip.id && line.status !== "duplicate").map((line) => ({ bill: bill.no || `#${bill.id}`, amount: line.amount, status: line.status })));
  }
  const monthMoves = pack.moves.filter((row) => row.date.slice(0, 7) === month);
  const moves = monthMoves.filter((row) => {
    if (status && row.status !== status) return false;
    if (kind && row.kind !== kind) return false;
    if (!q) return true;
    return `${row.gp} ${row.destination} ${row.client} ${row.remarks} ${row.driver} ${row.vehicle} ${row.carrier} ${row.description} ${row.stis.map((item) => item.issue).join(" ")}`.toLowerCase().includes(q);
  });
  return {
    ...empty,
    error: pack.storeErrors.length ? `Could not read the ${pack.storeErrors.join(", ")}. The page shows only what could be read.` : "",
    month,
    generated: pack.generated,
    window: pack.window,
    passes30: recent.length,
    trips30: tripKeys.size,
    shops30: recent.filter((row) => row.kind === "shop").length,
    units30: recent.filter((row) => row.kind === "production").length,
    pieces30: recent.reduce((sum, row) => sum + row.pcs, 0),
    transit: open.length,
    transitPieces: open.reduce((sum, row) => sum + row.units, 0),
    late: open.filter((row) => row.days > 7).length,
    received30: received.length,
    avgDays: received.length ? Math.round((received.reduce((sum, row) => sum + row.days, 0) / received.length) * 10) / 10 : 0,
    months: [...months].filter(Boolean).sort().reverse(),
    monthPasses: monthMoves.length,
    monthOpen: monthMoves.filter((row) => row.status === "in transit" || row.status === "partly received").length,
    monthPieces: monthMoves.reduce((sum, row) => sum + row.pcs, 0),
    moves,
    loose: pack.loose.filter((row) => row.date.slice(0, 7) === month),
    entries: pack.entries.filter((row) => row.date.slice(0, 7) === month).sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id),
    trips,
    bills: monthBills,
    rates: pack.rates,
    rateAt: pack.rateAt,
    loggedCharges: pack.entries.filter((row) => row.date.slice(0, 7) === month).reduce((sum, row) => sum + row.charges, 0),
  };
}

export type CheckedBill = Bill;

/**
 * Every vendor bill, each checked against the trips of its own month, plus the logged trip charges per month that has a
 * bill or a logged trip. For finance: the warehouse page shows one month at a time. Null when the transport list cannot
 * be read at all.
 */
export async function getTransportBillBook(): Promise<{ bills: Bill[]; logged: Record<string, number>; generated: string; error: string } | null> {
  const pack = await load();
  if (!pack) return null;
  const bills = pack.bills.map((bill) => checkBill(bill, tripsFor(text(bill.month, 7), pack), pack.rates));
  const months = new Set<string>(bills.map((b) => b.month).filter(Boolean));
  for (const row of pack.entries) if (row.date) months.add(row.date.slice(0, 7));
  const logged: Record<string, number> = {};
  for (const month of months) logged[month] = tripsFor(month, pack).reduce((total, trip) => total + trip.charges, 0);
  return {
    bills,
    logged,
    generated: pack.generated,
    error: pack.storeErrors.length ? `Could not read the ${pack.storeErrors.join(", ")}. Totals use only what could be read.` : "",
  };
}
