// Second-person control on pay and leave, pure: which change needs Ata or finance, who may decide it, and how a change is
// written into its document. A change that waits is kept in a document of its own (HR_CHANGES_KEY), so no pay figure can
// pick it up before somebody says yes. The private limit is passed in; nothing here returns it or puts it in a message.
import { HR_FILES_KEY, HR_RECURRING_KEY, hrLeaveKey, hrPayKey } from "@/lib/constants";
import type { HrChange, HrChangeRequest, HrFile, HrLeaveDoc, HrPayDoc, HrRecurringDoc } from "@/lib/types";
import { holdsPower, isCeoApprover, samePerson } from "@/lib/powers";

/** Ata, or the finance head: named people, as for the petty cash and purchase order approvals. Not a role, not the tech master. */
export const isPayApprover = (email: string) => isCeoApprover(email) || holdsPower(email, "finance_head");

/** The limit from HR_PAY_LIMIT: rupees, or null when it is not set or not a number. Null makes every pay item wait. */
export function readLimit(raw: string | undefined): number | null {
  const text = String(raw ?? "").replace(/[,\s]/g, "");
  return /^\d+(\.\d+)?$/.test(text) ? Number(text) : null;
}

export type ChangeFacts = {
  /** a pay change (the limit applies), or leave (only HR's own record matters) */
  pay: boolean;
  amount: number;
  /** what HR already added for this person and cycle without an approval: splitting one item into small ones does not help */
  already: number;
  limit: number | null;
  /** the record belongs to somebody who can write HR pay, or it is not known whose record HR's own is */
  hrRecord: boolean;
  /** it changes something that was approved before */
  approvedBefore: boolean;
};

export function needsApproval(f: ChangeFacts): boolean {
  if (f.hrRecord || f.approvedBefore) return true;
  return f.pay && (f.limit === null || f.amount + f.already > f.limit);
}

const inCycle = (from: string, to: string, period: string) => from <= period && (!to || to >= period);

/** Rupees HR added for this person and cycle that nobody else approved: items by hand, monthly items, new loans. */
export function unapprovedTotal(employeeId: string, period: string, pay: HrPayDoc, standing: HrRecurringDoc): number {
  const sum = (list: { amount: number }[]) => list.reduce((s, i) => s + i.amount, 0);
  return (
    sum(pay.items.filter((i) => i.employee_id === employeeId && i.source !== "policy" && !i.approved_by)) +
    sum(standing.items.filter((i) => i.employee_id === employeeId && !i.approved_by && inCycle(i.from, i.to, period))) +
    sum(standing.loans.filter((l) => l.employee_id === employeeId && !l.approved_by && l.start === period).map((l) => ({ amount: l.total })))
  );
}

/** Why this person may not decide the request, or "" when they may. `myId` is their own employee ID, "" when not linked. */
export function decideProblem(r: Pick<HrChangeRequest, "employee_id" | "by_email">, who: { email: string; myId: string }): string {
  if (!isPayApprover(who.email)) return "Ata or the finance head decides this.";
  if (samePerson(r.by_email, who.email)) return "You asked for this yourself, so someone else decides it.";
  if (who.myId && who.myId === r.employee_id) return "This is your own record, so someone else decides it.";
  // Ata may not be on the payroll at all. The finance head is, and without the link their own record would not be noticed.
  if (!who.myId && !isCeoApprover(who.email)) return "Your login is not linked to your employee record yet, so your own record could not be told apart. Ask HR to link it.";
  return "";
}

/** The document a change belongs to. "link" is not in a document of HR's: the caller saves it with the login. */
export function docOf(c: HrChange): { key: string; empty: unknown } | null {
  switch (c.op) {
    case "item-add":
    case "item-del":
    case "cut":
      return { key: hrPayKey(c.period), empty: { items: [] } };
    case "rec-add":
    case "rec-stop":
    case "loan-add":
    case "loan-stop":
      return { key: HR_RECURRING_KEY, empty: { items: [], loans: [] } };
    case "grant":
    case "leave-cancel":
      return { key: hrLeaveKey(c.year), empty: { requests: [], grants: [] } };
    case "increment":
      return { key: HR_FILES_KEY, empty: {} };
    case "link":
      return null;
  }
}

/** Writes one change into its document. Doing it twice changes nothing more, so an approval that stopped halfway can be finished. */
export function applyChange(doc: unknown, c: HrChange, approvedBy = ""): unknown {
  const stamp = approvedBy ? { approved_by: approvedBy } : {};
  const add = <T extends { id: string }>(list: T[], x: T) => (list.some((i) => i.id === x.id) ? list : [...list, { ...x, ...stamp }]);
  switch (c.op) {
    case "item-add": {
      const d = doc as HrPayDoc;
      return { ...d, items: add(d.items, c.item) };
    }
    case "item-del": {
      const d = doc as HrPayDoc;
      return { ...d, items: d.items.filter((i) => i.id !== c.id) };
    }
    case "cut": {
      const d = doc as HrPayDoc;
      const keep = d.items.filter((i) => !(i.source === "policy" && i.employee_id === c.employee_id));
      return { ...d, items: c.item ? [...keep, { ...c.item, ...stamp }] : keep };
    }
    case "rec-add": {
      const d = doc as HrRecurringDoc;
      return { ...d, items: add(d.items, c.item) };
    }
    case "rec-stop": {
      const d = doc as HrRecurringDoc;
      return { ...d, items: d.items.map((r) => (r.id === c.id ? { ...r, to: c.last < r.from ? r.from : c.last } : r)) };
    }
    case "loan-add": {
      const d = doc as HrRecurringDoc;
      return { ...d, loans: add(d.loans, c.loan) };
    }
    case "loan-stop": {
      const d = doc as HrRecurringDoc;
      return { ...d, loans: d.loans.map((l) => (l.id === c.id ? { ...l, stop: c.last < l.start ? l.start : c.last } : l)) };
    }
    case "grant": {
      const d = doc as HrLeaveDoc;
      return { ...d, grants: add(d.grants, c.grant) };
    }
    case "leave-cancel": {
      const d = doc as HrLeaveDoc;
      const done = new Set(["cancelled", "rejected"]);
      return {
        ...d,
        requests: d.requests.map((r) => (r.id === c.id && !done.has(r.status) ? { ...r, status: "cancelled" as const, decided_by: approvedBy || c.by, decided_at: c.at, decision_note: c.note } : r)),
      };
    }
    case "increment": {
      const d = doc as Record<string, HrFile>;
      const old = d[c.employee_id] || {};
      const list = old.increments || [];
      const same = list.some((i) => i.date === c.inc.date && i.from === c.inc.from && i.to === c.inc.to && i.by === c.inc.by);
      if (same) return d;
      return { ...d, [c.employee_id]: { ...old, increments: [...list, c.inc].sort((a, b) => b.date.localeCompare(a.date)), updated_at: new Date().toISOString(), updated_by: approvedBy || c.inc.by } };
    }
    case "link":
      return doc;
  }
}
