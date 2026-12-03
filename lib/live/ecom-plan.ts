// Campaign plan for the next two months, and its questions and ideas. Port of finance-dashboard/api/marketing/plan.js.
// The plan is the app_config row `campaign_plan`: written on Ata's side and read-only here. Notes are the app_config
// row `campaign_plan_notes` (same schema as the legacy handler, so both dashboards see the same notes).
import { canOpen } from "@/lib/access";
import { readAppConfig, writeAppConfig } from "./app-config";
import { clearFallback, markFallback } from "./fallback-state";

const PLAN_KEY = "campaign_plan";
const NOTES_KEY = "campaign_plan_notes";
const AUTHOR = "xsatta-commits";
const MONTH = /^20[0-9][0-9]-(0[1-9]|1[0-2])$/;

export const PLAN_FALLBACK = "ecom-plan:campaign";
export const NOTES_FALLBACK = "ecom-plan:notes";

export type PlanWeek = { dates: string; theme: string; message: string; lead_with: string[]; why: string };

export type PlanMonth = {
  month: string;
  chapter: string;
  runs: string;
  state: string;
  state_note?: string;
  next_chapter?: string;
  idea: string;
  ecom: { target: string; ads_budget: string; sms_budget: string; steer_by: string; last_year?: string };
  rules: string[];
  weeks: PlanWeek[];
  creative: { title: string; each_week: string[]; once: string[]; do_not: string[] };
  ads: { title: string; split: string[]; tests: string[]; land_on: string; report_weekly: string[]; data_gap?: string };
  stock: { title: string; as_of: string; note: string; cols: string[]; rows: (string | number)[][]; warning?: string };
  open: string[];
};

export type CampaignPlan = { updated: string; scope: string; months: PlanMonth[] };

export type PlanNote = {
  id: number;
  month: string;
  text: string;
  by: string;
  at: string;
  done: boolean;
  done_by: string | null;
  mine: boolean;
};

type RawNote = {
  id: number;
  month: string;
  text: string;
  by: string;
  by_name?: string;
  at: string;
  done?: boolean;
  done_by?: string;
  done_by_name?: string;
};
type NotesDoc = { schema: number; next_id: number; notes: RawNote[] };

const EMPTY_NOTES: NotesDoc = { schema: 1, next_id: 1, notes: [] };

// Same audience as the legacy handler: admins, and the creative, marketing, e-commerce and all-department logins.
// In this app those map to the access modules: access (admin), creative, marketing, ecom.
export function planAccess(email: string) {
  return canOpen(email, "access") || canOpen(email, "creative") || canOpen(email, "marketing") || canOpen(email, "ecom");
}

export function isAdminEmail(email: string) {
  return canOpen(email, "access");
}

export async function loadCampaignPlan(): Promise<{ plan: CampaignPlan | null; source: string }> {
  // the saved row; null when it is missing or cannot be read (the reason is marked for the tab)
  const plan = await readAppConfig<CampaignPlan>(PLAN_KEY);
  if (plan && Array.isArray(plan.months)) {
    clearFallback(PLAN_FALLBACK);
    return { plan, source: "live" };
  }
  markFallback(PLAN_FALLBACK, "The campaign plan is not available: it is not saved in the app yet, or the app could not read it.");
  return { plan: null, source: "none" };
}

function realNotes(doc: NotesDoc | null): RawNote[] {
  const list = doc && Array.isArray(doc.notes) ? doc.notes : [];
  return list.filter((n) => n && typeof n === "object" && Number.isInteger(n.id));
}

function publicNotes(doc: NotesDoc | null, caller: string): PlanNote[] {
  return realNotes(doc)
    .slice(-200)
    .map((n) => ({
      id: n.id,
      month: n.month,
      text: n.text,
      by: n.by_name || "someone",
      at: n.at,
      done: !!n.done,
      done_by: n.done ? n.done_by_name || null : null,
      mine: n.by === caller,
    }));
}

export async function loadPlanNotes(email: string): Promise<{ notes: PlanNote[]; ok: boolean }> {
  // notes are written by the team during the day, so the short cache; a save from this process clears it at once
  const doc = await readAppConfig<NotesDoc>(NOTES_KEY);
  if (!doc) {
    markFallback(NOTES_FALLBACK, "The plan notes are not available: they are not saved in the app yet, or the app could not read them. The list may be incomplete.");
    return { notes: [], ok: false };
  }
  clearFallback(NOTES_FALLBACK);
  return { notes: publicNotes(doc, email), ok: true };
}

function displayName(email: string) {
  return email.split("@")[0];
}

// Read, mutate, write. The read is fresh so the save starts from the current row. A missing row starts empty; a row
// that cannot be read throws, so nothing is written over it. The mutator may throw a plain Error for a refusal.
async function updateNotes(mutate: (cur: NotesDoc) => NotesDoc): Promise<void> {
  const cur = (await readAppConfig<NotesDoc>(NOTES_KEY, { fresh: true })) ?? EMPTY_NOTES;
  await writeAppConfig(NOTES_KEY, mutate(cur), AUTHOR);
}

export async function addPlanNote(email: string, month: string, textIn: string): Promise<PlanNote[]> {
  if (!planAccess(email)) throw new Error("Not for this login");
  const text = textIn.replace(/\s+/g, " ").trim();
  if (!MONTH.test(month)) throw new Error("month must be YYYY-MM");
  if (text.length < 3) throw new Error("write the question or idea first");
  if (text.length > 600) throw new Error("keep it under 600 characters");
  const now = new Date().toISOString();
  let out: PlanNote[] = [];
  await updateNotes((cur) => {
    const kept = realNotes(cur);
    const c = { schema: 1, next_id: cur.next_id || 1, notes: kept };
    const mine = c.notes.filter((n) => n.by === email && now.slice(0, 10) === String(n.at).slice(0, 10)).length;
    if (mine >= 30) throw new Error("that is a lot for one day; please gather the rest into one note");
    const id = c.next_id || 1;
    const next: NotesDoc = {
      schema: 1,
      next_id: id + 1,
      notes: c.notes.concat([{ id, month, text, by: email, by_name: displayName(email), at: now }]).slice(-500),
    };
    out = publicNotes(next, email);
    return next;
  });
  return out;
}

export async function closePlanNote(email: string, id: number): Promise<PlanNote[]> {
  if (!planAccess(email)) throw new Error("Not for this login");
  if (!id) throw new Error("note_done needs the id of a note");
  const admin = isAdminEmail(email);
  const now = new Date().toISOString();
  let out: PlanNote[] = [];
  await updateNotes((cur) => {
    const c = { schema: 1, next_id: cur.next_id || 1, notes: realNotes(cur) };
    const i = c.notes.findIndex((n) => n.id === id);
    if (i < 0) throw new Error("no such note");
    if (!admin && c.notes[i].by !== email) throw new Error("only the writer or an admin can close a note");
    const notes = c.notes.slice();
    notes[i] = { ...notes[i], done: true, done_by: email, done_by_name: displayName(email), done_at: now } as RawNote;
    const next: NotesDoc = { ...c, notes };
    out = publicNotes(next, email);
    return next;
  });
  return out;
}
