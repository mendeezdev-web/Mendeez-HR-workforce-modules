import { readAppConfig } from "@/lib/live/app-config";
import { defectSummaries, pinsByStore, walkSummariesBetween, type WalkDoc } from "@/lib/records/photo-walks";
import { SHOPS } from "@/lib/shops";
import { addDays, pktToday } from "@/lib/services/dates";

const RULE_DAYS = 7;
const RED_AFTER = 3;
const ESCALATE_DAYS = 7;
const MAINT = ["maintenance", "it_pos", "safety"];

type Issue = { station: string; severity: string; text: string };
type Walk = {
  role?: string;
  store?: string;
  date?: string;
  status?: string;
  finished_at?: string;
  gps?: { flag?: string };
  scores?: { condition?: number | null; critical?: number; issues?: { station?: string; severity?: string; text?: string }[] };
  visit?: {
    obs?: { footfall?: string; staff_present?: unknown[]; staff_expected?: number; blocker?: string; targets_known?: boolean | null };
    complaints?: { open?: number };
  };
};
type DefectRaw = {
  id?: string;
  store?: string;
  date?: string;
  station?: string;
  severity?: string;
  category?: string;
  text?: string;
  status?: string;
  opened_at?: string;
  last_seen?: string;
  seen_count?: number;
  closed_at?: string;
};

export type VisitMark = { date: string; state: "done" | "started" | "none"; gps: boolean };
export type VisitShop = {
  code: string;
  name: string;
  need: number;
  due: boolean;
  lastVisit: string | null;
  daysSince: number | null;
  why: string;
  week: VisitMark[];
  walked: number;
  onTime: number;
  condition: number | null;
  critical: number;
  visitDate: string | null;
  visitCondition: number | null;
  visitCritical: number;
  footfall: string;
  staff: string;
  blocker: string;
  found: string;
  gap: string;
};
export type VisitDefect = {
  id: string;
  shop: string;
  code: string;
  station: string;
  severity: string;
  category: string;
  text: string;
  status: string;
  opened: string;
  age: number;
  seen: number;
  red: boolean;
  group: "evidence" | "red" | "claimed" | "open" | "closed";
};
export type RetailVisits = {
  today: string;
  visited: number;
  shops: VisitShop[];
  defects: VisitDefect[];
};

function dueBy(day: string) {
  return new Date(day + "T00:00:00Z").getUTCDay() === 5 ? "17:00" : "13:00";
}

function ageOf(opened: string, today: string) {
  const day = String(opened || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return 0;
  return Math.max(0, Math.round((Date.parse(today + "T00:00:00Z") - Date.parse(day + "T00:00:00Z")) / 86400000));
}

function issuesOf(walk: Walk): Issue[] {
  return (walk.scores?.issues || [])
    .map((issue) => ({ station: String(issue.station || ""), severity: String(issue.severity || ""), text: String(issue.text || "").slice(0, 140) }))
    .filter((issue) => issue.text);
}

const FRESH_MS = 60_000;
const STALE_MS = 15 * 60_000;
let held: { at: number; day: string; data: RetailVisits } | null = null;
let running: Promise<RetailVisits> | null = null;
/** Bumped by forgetRetailVisits, so a read that started before a save never becomes the held copy. */
let generation = 0;

/** One read at a time: callers that arrive while a read runs share it. A failed read is not kept. */
function refresh(): Promise<RetailVisits> {
  if (!running) {
    const mine = generation;
    const read: Promise<RetailVisits> = loadRetailVisits()
      .then((data) => {
        if (mine === generation) held = { at: Date.now(), day: data.today, data };
        return data;
      })
      .finally(() => {
        if (running === read) running = null;
      });
    running = read;
  }
  return running;
}

/** Drops the held board, so the next read is fresh. Called after a walk, a visit or a defect changes. */
export function forgetRetailVisits() {
  generation += 1;
  held = null;
  running = null;
}

/**
 * The store-visit board. A copy read within the last minute is served as it is. A copy up to 15 minutes old (same PKT
 * day) is served at once while a fresh read runs behind it, so the ASM's phone is never held by the database.
 */
export async function getRetailVisits(): Promise<RetailVisits> {
  const age = held ? Date.now() - held.at : Infinity;
  if (held && held.day === pktToday()) {
    if (age < FRESH_MS) return held.data;
    if (age < STALE_MS) {
      refresh().catch(() => null);
      return held.data;
    }
  }
  return refresh();
}

async function loadRetailVisits(): Promise<RetailVisits> {
  const today = pktToday();
  const from = addDays(today, -6);
  const lookback = addDays(today, -30);
  // Without the pictures: the whole walks for 30 days were about 11 MB.
  // The four reads are independent, so they run together.
  const [summaries, pins, book, rawDefects] = await Promise.all([
    walkSummariesBetween(lookback, today),
    pinsByStore(),
    readAppConfig<{ complaints?: { store_code?: string; closed?: boolean }[] }>("complaints"),
    defectSummaries() as Promise<DefectRaw[]>,
  ]);
  const walks: Walk[] = summaries.filter((walk: WalkDoc) => walk.store) as Walk[];
  const complaints = new Map<string, number>();
  for (const row of Array.isArray(book?.complaints) ? book.complaints : []) {
    if (row.closed || !row.store_code) continue;
    complaints.set(row.store_code, (complaints.get(row.store_code) || 0) + 1);
  }
  const defects: VisitDefect[] = [];
  for (const row of rawDefects) {
    const code = String(row.store || "");
    const shop = SHOPS.find((item) => item.code === code);
    if (!shop) continue;
    const status = String(row.status || "open");
    if (status === "closed" && String(row.closed_at || "") < lookback) continue;
    const seen = Number(row.seen_count) || 0;
    const age = ageOf(String(row.opened_at || row.date || ""), today);
    const red = seen >= RED_AFTER;
    const group = status === "evidence" ? "evidence" : status === "fixed_claimed" ? "claimed" : status === "closed" ? "closed" : red ? "red" : "open";
    defects.push({
      id: String(row.id || ""),
      shop: shop.name,
      code,
      station: String(row.station || ""),
      severity: String(row.severity || ""),
      category: String(row.category || "other"),
      text: String(row.text || "").slice(0, 180),
      status,
      opened: String(row.date || "").slice(0, 10),
      age,
      seen,
      red,
      group,
    });
  }
  defects.sort((a, b) => b.opened.localeCompare(a.opened) || b.id.localeCompare(a.id));
  const days = Array.from({ length: 7 }, (_, index) => addDays(today, index - 6));
  const shops: VisitShop[] = SHOPS.map((shop) => {
    const mine = walks.filter((walk) => walk.store === shop.code);
    const visits = mine.filter((walk) => walk.role === "asm").sort((a, b) => String(a.date).localeCompare(String(b.date)));
    const manager = mine.filter((walk) => walk.role !== "asm");
    const last = [...visits].reverse().find((walk) => walk.status === "done") || null;
    const daysSince = last?.date ? Math.round((Date.parse(today + "T00:00:00Z") - Date.parse(last.date + "T00:00:00Z")) / 86400000) : null;
    const due = daysSince == null || daysSince >= RULE_DAYS;
    const weekWalks = manager.filter((walk) => walk.date && walk.date >= from && walk.status === "done");
    const conditions = weekWalks.map((walk) => walk.scores?.condition).filter((value): value is number => value != null);
    const open = defects.filter((row) => row.code === shop.code && row.status !== "closed");
    const critical = open.filter((row) => row.severity === "critical").length;
    const coming = open.filter((row) => row.red).length;
    const old = open.filter((row) => row.age >= ESCALATE_DAYS).length;
    const evidence = defects.filter((row) => row.code === shop.code && row.status === "evidence").length;
    const pin = pins[shop.code];
    const why = [
      daysSince == null ? "never visited" : due ? `${daysSince} days since the last visit` : "",
      critical ? `${critical} critical open` : "",
      coming ? `${coming} coming back` : "",
      old ? `${old} older than 7 days` : "",
      evidence ? `${evidence} fixed on a photo, waiting to close` : "",
      !pin || pin.provisional ? "shop pin not confirmed" : "",
    ].filter(Boolean).join(" · ") || "Nothing pressing";
    const need = (due ? 40 : 0) + Math.min(30, critical * 10) + Math.min(15, coming * 5) + Math.min(15, old * 3) + (daysSince == null ? 10 : Math.min(10, daysSince)) + (!pin || pin.provisional ? 5 : 0) + Math.min(20, (complaints.get(shop.code) || 0) * 5);
    const week = days.map((day) => {
      const visit = visits.find((row) => row.date === day);
      if (!visit) return { date: day, state: "none" as const, gps: false };
      return { date: day, state: visit.status === "done" ? "done" as const : "started" as const, gps: visit.gps?.flag === "ok" || visit.gps?.flag === "pinned_now" };
    });
    const found = last ? issuesOf(last).filter((issue) => issue.severity === "critical" || issue.severity === "high").map((issue) => `${issue.station}: ${issue.text}`).slice(0, 3).join("; ") : "";
    const visitCondition = last?.scores?.condition ?? null;
    const weekCondition = conditions.length ? Math.round(conditions.reduce((sum, value) => sum + value, 0) / conditions.length) : null;
    let gap = "";
    if (last && weekCondition != null && weekCondition >= 75 && (last.scores?.critical || 0) > 0) gap = "Walks look clean, the visit found something critical";
    else if (weekWalks.length < 4) gap = `Walks missing (${weekWalks.length} of 7)`;
    else if (visitCondition != null && weekCondition != null && visitCondition < weekCondition - 15) gap = `Visit scored ${weekCondition - visitCondition} points lower`;
    const obs = last?.visit?.obs;
    return {
      code: shop.code,
      name: shop.name,
      need,
      due,
      lastVisit: last?.date || null,
      daysSince,
      why,
      week,
      walked: weekWalks.length,
      onTime: weekWalks.filter((walk) => walk.finished_at && walk.finished_at.slice(11, 16) <= dueBy(walk.date || "")).length,
      condition: weekCondition,
      critical: weekWalks.reduce((sum, walk) => sum + (walk.scores?.critical || 0), 0),
      visitDate: last?.date || null,
      visitCondition,
      visitCritical: last?.scores?.critical || 0,
      footfall: obs?.footfall || "",
      staff: obs && obs.staff_expected != null ? `${(obs.staff_present || []).length}/${obs.staff_expected}` : "",
      blocker: String(obs?.blocker || "").slice(0, 160),
      found,
      gap,
    };
  });

  return { today, visited: shops.filter((shop) => !shop.due).length, shops, defects };
}

export function visitDays(today: string) {
  return Array.from({ length: 7 }, (_, index) => addDays(today, index - 6));
}

export const MAINT_CATEGORIES = MAINT;
