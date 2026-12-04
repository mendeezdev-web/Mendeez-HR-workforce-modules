// The ASM visit's own rules, as pure functions: the shelf check list, the visit form, and what must be done before the
// visit can finish. Port of the visit parts of finance-dashboard/api/pwalk/walk.js. No database access here.
import { PhotoWalkError } from "@/lib/records/photo-errors";

export type ShelfTarget = { barcode: string; design: string; name: string; sold_30d: number; found: boolean | null };
export type ComplaintCount = { open: number; awaiting_verdict: number };
export type Visit = {
  cash: { drawer_counted: number; petty_counted: number | null; drawer_book: number | null; petty_book: number | null; drawer_diff: number | null; petty_diff: number | null; note: string } | null;
  obs: { staff_present: string[]; staff_expected: number | null; footfall: "quiet" | "normal" | "busy" | null; blocker: string; customer: string; targets_known: boolean | null } | null;
  shelf: ShelfTarget[];
  rewards_reviewed: number;
  checks: { attendance_working: boolean; attendance_records: boolean; attendance_note: string; repairs_note: string; grooming_note: string } | null;
  // The register's counts are re-read when the form is submitted; the ASM ticks that he has read them.
  complaints: { open: number; awaiting_verdict: number; reviewed: boolean; note: string | null };
  submitted_at: string | null;
  by: string | null;
};

type StockLine = { oh: number; s30: number; bc: string; d: string; nm: string };

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const yn = (v: unknown): boolean | null => (v === true || v === "yes" ? true : v === false || v === "no" ? false : null);
const txt = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);

/** Up to five lines the shop has none of on the shelf but sold in the last 30 days: the ASM confirms each is really empty. */
export function shelfTargets(lines: StockLine[]): ShelfTarget[] {
  return lines
    .filter((l) => Number(l.oh) === 0 && Number(l.s30) > 0)
    .sort((a, b) => Number(b.s30) - Number(a.s30))
    .slice(0, 5)
    .map((l) => ({ barcode: String(l.bc || ""), design: String(l.d || "").trim(), name: String(l.nm || "").trim(), sold_30d: Number(l.s30) || 0, found: null }));
}

/** The visit as it stands when it starts: the shelf list and the register as it was then. */
export function newVisit(shelf: ShelfTarget[], complaints: ComplaintCount): Visit {
  return {
    cash: null,
    obs: null,
    shelf,
    rewards_reviewed: 0,
    checks: null,
    complaints: { ...complaints, reviewed: false, note: null },
    submitted_at: null,
    by: null,
  };
}

/**
 * Applies the visit form. `complaints` is the register as it is now. Throws a PhotoWalkError with the reason when a
 * required answer is missing: the drawer count and the attendance checks.
 */
export function applyVisit(visit: Visit, raw: unknown, complaints: ComplaintCount, by: string, at: string): Visit {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const c = (r.cash && typeof r.cash === "object" ? r.cash : {}) as Record<string, unknown>;
  const drawer = num(c.drawer_counted);
  if (drawer === null || drawer < 0) throw new PhotoWalkError(400, "Count the drawer: type the cash in it (0 if empty).");
  const petty = num(c.petty_counted);
  const drawerBook = num(c.drawer_book);
  const pettyBook = num(c.petty_book);
  const cash = {
    drawer_counted: drawer,
    petty_counted: petty === null ? null : Math.max(0, petty),
    drawer_book: drawerBook,
    petty_book: pettyBook,
    drawer_diff: drawerBook === null ? null : drawer - drawerBook,
    petty_diff: pettyBook === null || petty === null ? null : petty - pettyBook,
    note: txt(c.note, 200),
  };

  const o = (r.obs && typeof r.obs === "object" ? r.obs : {}) as Record<string, unknown>;
  const footfall = ["quiet", "normal", "busy"].includes(String(o.footfall ?? "")) ? (String(o.footfall) as "quiet" | "normal" | "busy") : null;
  const obs = {
    staff_present: Array.isArray(o.staff_present) ? o.staff_present.slice(0, 12).map((x) => txt(x, 40)).filter(Boolean) : [],
    staff_expected: num(o.staff_expected),
    footfall,
    blocker: txt(o.blocker, 300),
    customer: txt(o.customer, 300),
    targets_known: yn(o.targets_known),
  };

  // shelf_found: [{ i, found }] where i is the line's position in the visit's shelf list
  const found = Array.isArray(r.shelf_found) ? (r.shelf_found as { i?: unknown; found?: unknown }[]) : [];
  const shelf = visit.shelf.map((t, i) => {
    const f = found.find((x) => Number(x?.i) === i);
    return f && (f.found === true || f.found === false) ? { ...t, found: f.found } : t;
  });

  const ck = (r.checks && typeof r.checks === "object" ? r.checks : {}) as Record<string, unknown>;
  const attendanceWorking = yn(ck.attendance_working);
  const attendanceRecords = yn(ck.attendance_records);
  if (attendanceWorking === null || attendanceRecords === null) {
    throw new PhotoWalkError(400, "Tick the attendance machine and the attendance record (yes or no).");
  }

  return {
    cash,
    obs,
    shelf,
    rewards_reviewed: Math.max(0, Math.round(Number(r.rewards_reviewed) || 0)),
    checks: {
      attendance_working: attendanceWorking,
      attendance_records: attendanceRecords,
      attendance_note: txt(ck.attendance_note, 200),
      repairs_note: txt(ck.repairs_note, 400),
      grooming_note: txt(ck.grooming_note, 200),
    },
    complaints: {
      open: complaints.open,
      awaiting_verdict: complaints.awaiting_verdict,
      reviewed: r.complaints_reviewed === true,
      note: txt(r.complaints_note, 300) || null,
    },
    submitted_at: at,
    by,
  };
}

/** Why the visit cannot finish yet, or null when it can. Open complaints must be ticked as reviewed. */
export function visitBlocker(visit: Visit | null | undefined, complaints: ComplaintCount): string | null {
  if (!visit) return "This walk has no visit form.";
  if (!visit.submitted_at) return "Fill the visit form first (the drawer count and what you saw).";
  if (complaints.open > 0 && !visit.complaints.reviewed) {
    const n = complaints.open;
    return `${n} open complaint${n === 1 ? "" : "s"} at this shop. Go through the register and tick that you have reviewed them before finishing.`;
  }
  return null;
}
