import { readFileSync } from "node:fs";
import { join } from "node:path";
import { readAppConfig } from "@/lib/live/app-config";
import { SHOPS } from "@/lib/shops";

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

function pktToday() {
  return new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 10);
}

function addDays(iso: string, days: number) {
  const date = new Date(iso + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function dueBy(day: string) {
  return new Date(day + "T00:00:00Z").getUTCDay() === 5 ? "17:00" : "13:00";
}

/** walks, pins, defects and the complaint book are authored state written by this app, not a generated feed */
// Reads are pinned to <cwd>/data so Turbopack does not trace the whole project for a dynamic path.
const DATA_DIR = join(process.cwd(), "data");

function read(file: string) {
  try {
    const rel = file.replace(/^data[\\/]/, "");
    return JSON.parse(readFileSync(join(DATA_DIR, rel), "utf8").replace(/^\uFEFF/, "")) as Record<string, unknown>;
  } catch {
    return null;
  }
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

let held: { at: number; data: RetailVisits } | null = null;

export async function getRetailVisits(): Promise<RetailVisits> {
  if (held && Date.now() - held.at < 60_000) return held.data;
  const data = await loadRetailVisits();
  held = { at: Date.now(), data };
  return data;
}

async function loadRetailVisits(): Promise<RetailVisits> {
  const today = pktToday();
  const from = addDays(today, -6);
  const lookback = addDays(today, -30);
  const months = [...new Set([today.slice(0, 7), lookback.slice(0, 7)])];
  const walks: Walk[] = [];
  for (const month of months) {
    const file = read(`data/app/photo_walks/${month}.json`);
    for (const walk of Object.values((file?.walks || {}) as Record<string, Walk>)) {
      if (walk?.date && walk.date >= lookback && walk.date <= today && walk.store) walks.push(walk);
    }
  }
  const pins = (read("data/app/photo_walk_pins.json")?.pins || {}) as Record<string, { provisional?: boolean }>;
  const complaints = new Map<string, number>();
  const book = await readAppConfig<{ complaints?: { store_code?: string; closed?: boolean }[] }>("complaints");
  for (const row of Array.isArray(book?.complaints) ? book.complaints : []) {
    if (row.closed || !row.store_code) continue;
    complaints.set(row.store_code, (complaints.get(row.store_code) || 0) + 1);
  }
  const rawDefects = ((read("data/app/photo_walk_defects.json")?.defects || []) as DefectRaw[]);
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
