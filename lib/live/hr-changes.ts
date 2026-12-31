// Pay and leave changes on their way to the pay documents. HR's actions hand every change to submitChanges: it is made at
// once, or it is kept on HR > Pay approvals until Ata or the finance head decides (rules in lib/hr/pay-control.ts).
//
// The private limit is the environment variable HR_PAY_LIMIT, read here and nowhere else. It is never sent to a page,
// written to a document or logged. While it is not set, every pay item waits. Server-only.
import { FULL, HR_CHANGES_KEEP_DAYS, HR_CHANGES_KEY } from "@/lib/constants";
import type { HrChange, HrChangeDoc, HrChangeRequest } from "@/lib/types";
import { directory, person } from "@/lib/access";
import { notify } from "@/lib/cron/notify";
import { applyChange, decideProblem, docOf, needsApproval, readLimit, unapprovedTotal } from "@/lib/hr/pay-control";
import { newId } from "@/lib/hr/leave";
import { readAppConfig } from "@/lib/live/app-config";
import { changeDoc, getPayDoc, getRecurring } from "@/lib/live/hr-docs";
import { isCeoApprover } from "@/lib/powers";
import { emailOfEmployee, linkEmployee, readStaffLogins, staffLoginOf } from "@/lib/services/staff-logins";

const EMPTY: HrChangeDoc = { items: [] };

/** True for a login that can write HR pay: HR, the owner and the tech master. */
export function writesHrPay(email: string): boolean {
  const p = person(email);
  return !!p && p.active && FULL.has(p.role);
}

/**
 * The employee records of the people who can write HR pay. `unlinked` names the HR logins (and `actor`) with no record
 * linked: until they are linked nobody can tell which record is HR's own, so everything `actor` adds waits.
 */
export async function hrRecords(actor = ""): Promise<{ ids: Set<string>; unlinked: string[] }> {
  const logins = await readStaffLogins({ fresh: true });
  const idOf = (email: string) => logins[email.toLowerCase()]?.employee_id?.trim() || "";
  const writers = directory().filter((p) => p.active && FULL.has(p.role));
  const unlinked = writers.filter((p) => !idOf(p.email) && (p.role === "hr" || (p.email === actor.toLowerCase() && !isCeoApprover(p.email))));
  return { ids: new Set(writers.map((p) => idOf(p.email)).filter(Boolean)), unlinked: unlinked.map((p) => p.name || p.email) };
}

export async function getChanges(opts?: { fresh?: boolean }): Promise<HrChangeRequest[]> {
  return (await readAppConfig<HrChangeDoc>(HR_CHANGES_KEY, opts))?.items || [];
}

export type Draft = {
  change: HrChange;
  employee_id: string;
  name: string;
  /** what it does, in words, for the person who decides */
  text: string;
  amount: number;
  /** false for leave and for a login link: the limit is about money */
  pay?: boolean;
  /** the cycle it counts in, so small items for one person are added up; leave out when it adds nothing new */
  period?: string;
  approvedBefore?: boolean;
  /** waits whatever the record: linking HR's own login decides which record is HR's */
  always?: boolean;
};

async function make(changes: HrChange[], by: string, approvedBy = "") {
  const byDoc = new Map<string, { empty: unknown; list: HrChange[] }>();
  for (const c of changes) {
    const d = docOf(c);
    if (c.op === "link") await linkEmployee(c.email, c.employee_id, by);
    if (d) byDoc.set(d.key, { empty: d.empty, list: [...(byDoc.get(d.key)?.list || []), c] });
  }
  for (const [key, { empty, list }] of byDoc) {
    await changeDoc<unknown>(key, empty, (doc) => list.reduce((d: unknown, c) => applyChange(d, c, approvedBy), doc), by);
  }
}

const cutKey = (c: HrChange) => (c.op === "cut" ? `${c.period}|${c.employee_id}` : "");

/** Makes the changes that need nobody else, and keeps the rest for Ata or finance. Says how many of each. */
export async function submitChanges(drafts: Draft[], who: { email: string; by: string }): Promise<{ made: number; waiting: number }> {
  if (!drafts.length) return { made: 0, waiting: 0 };
  const limit = readLimit(process.env.HR_PAY_LIMIT);
  const hr = await hrRecords(who.email);
  const already = new Map<string, number>();
  const now: Draft[] = [];
  const wait: Draft[] = [];
  for (const d of drafts) {
    const key = `${d.employee_id}|${d.period || ""}`;
    if (d.period && !already.has(key)) already.set(key, unapprovedTotal(d.employee_id, d.period, await getPayDoc(d.period, { fresh: true }), await getRecurring({ fresh: true })));
    const facts = { pay: d.pay !== false, amount: d.amount, already: already.get(key) || 0, limit, hrRecord: hr.ids.has(d.employee_id) || hr.unlinked.length > 0, approvedBefore: !!d.approvedBefore };
    (d.always || needsApproval(facts) ? wait : now).push(d);
  }
  // a new policy cut takes the place of one still waiting for the same person and cycle
  const cuts = new Set(drafts.map((d) => cutKey(d.change)).filter(Boolean));
  if (wait.length || cuts.size) {
    const at = new Date().toISOString();
    const oldest = new Date(Date.now() - HR_CHANGES_KEEP_DAYS * 86_400_000).toISOString();
    if (wait.length || (await getChanges({ fresh: true })).some((r) => r.status === "waiting" && cuts.has(cutKey(r.change)))) {
      await changeDoc<HrChangeDoc>(HR_CHANGES_KEY, EMPTY, (doc) => ({
        items: [
          ...doc.items
            .filter((r) => r.status === "waiting" || r.unfinished || (r.decided_at || r.at) > oldest)
            .map((r) => (r.status === "waiting" && cuts.has(cutKey(r.change)) ? { ...r, status: "withdrawn" as const, decided_by: who.by, decided_at: at, note: "Replaced by a newer cut" } : r)),
          ...wait.map((d): HrChangeRequest => ({
            id: newId("ch"), employee_id: d.employee_id, name: d.name, change: d.change, text: d.text, amount: d.amount,
            by: who.by, by_email: who.email, at, status: "waiting",
          })),
        ],
      }), who.email);
    }
  }
  await make(now.map((d) => d.change), who.email);
  if (wait.length) await tellAta(wait.length);
  return { made: now.length, waiting: wait.length };
}

/** A push to Ata's phone, without names or amounts: the push service is outside the company. */
export async function tellAta(n: number) {
  await notify("HR approval", `${n} HR change${n === 1 ? "" : "s"} wait${n === 1 ? "s" : ""} for you or finance: HR > Pay approvals.`, { url: "/hr?tab=changes" }).catch(() => false);
}

/**
 * Approves or declines waiting changes. The decision is saved first, so two approvers cannot both decide; then the change
 * is made. If that fails the request stays "unfinished" and approving it again finishes it. Throws "x:" messages.
 */
export async function decideChanges(ids: string[], approve: boolean, note: string, who: { email: string; by: string }): Promise<number> {
  const myId = (await staffLoginOf(who.email))?.employee_id?.trim() || "";
  if (approve) {
    // checked again now: another login may have been linked to that record while this waited
    for (const { id, change: c } of await getChanges({ fresh: true })) {
      const other = c.op === "link" && ids.includes(id) ? await emailOfEmployee(c.employee_id) : "";
      if (c.op === "link" && other && other !== c.email) throw new Error("x:Another login is linked to that record by now. Decline this one.");
    }
  }
  let taken: HrChangeRequest[] = [];
  await changeDoc<HrChangeDoc>(HR_CHANGES_KEY, EMPTY, (doc) => {
    taken = doc.items.filter((r) => ids.includes(r.id) && (r.status === "waiting" || (approve && r.unfinished)));
    if (!taken.length) return "x:That is already decided. Reload the page.";
    for (const r of taken) {
      const problem = decideProblem(r, { email: who.email, myId });
      if (problem) return `x:${r.name}: ${problem}`;
    }
    const at = new Date().toISOString();
    const chosen = new Set(taken.map((r) => r.id));
    return {
      items: doc.items.map((r) =>
        chosen.has(r.id) ? { ...r, status: approve ? ("approved" as const) : ("declined" as const), decided_by: who.by, decided_at: at, note, ...(approve ? { unfinished: true } : {}) } : r,
      ),
    };
  }, who.email);
  if (!approve) return taken.length;
  await make(taken.map((r) => r.change), who.email, who.by);
  const done = new Set(taken.map((r) => r.id));
  await changeDoc<HrChangeDoc>(HR_CHANGES_KEY, EMPTY, (doc) => ({ items: doc.items.map((r) => (done.has(r.id) ? { ...r, unfinished: false } : r)) }), who.email);
  return taken.length;
}

/** The person who asked takes their own waiting change back. */
export async function withdrawChange(id: string, who: { email: string; by: string }): Promise<void> {
  await changeDoc<HrChangeDoc>(HR_CHANGES_KEY, EMPTY, (doc) => {
    const r = doc.items.find((x) => x.id === id && x.by_email === who.email);
    if (!r || r.status !== "waiting") return "x:That is not waiting any more.";
    return { items: doc.items.map((x) => (x.id === id ? { ...x, status: "withdrawn" as const, decided_by: who.by, decided_at: new Date().toISOString() } : x)) };
  }, who.email);
}
