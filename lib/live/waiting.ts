// "Waiting for you" on Today: the first few lines of what the CEO page lists in full. The same readers and the same checks
// of who decides what; a person who decides nothing gets no list.
import { MONTH_NAMES, TARGETS_DUE_DAY, WAITING_MAX } from "@/lib/constants";
import type { AdminExpense, PettySheet, Waiting, WaitingLine } from "@/lib/types";
import { canOpen } from "@/lib/access";
import { monthUsable } from "@/lib/cron/promote-month";
import { getEscalations } from "@/lib/live/escalations";
import { logSummary } from "@/lib/live/special-discount";
import { readTargetsConfig } from "@/lib/live/targets-config";
import { soon } from "@/lib/live/today";
import { buyAsksForAta } from "@/lib/live/buy-limits";
import { isCeoApprover } from "@/lib/powers";
import { approvesExpenses, waitingEntries } from "@/lib/services/admin-expenses";
import { monthStart, pktToday } from "@/lib/services/dates";
import { approvesPettySheets, listPettySheets } from "@/lib/services/petty-sheets";

type Months = Record<string, { approved?: boolean; set_by?: unknown } | undefined>;
export type WaitingInput = {
  today: string;
  ceo: boolean;
  /** undefined: not this person's to decide. null: could not be read. */
  targets?: Months | null;
  /** months somebody proposed other targets for (targets.proposed) */
  proposed?: string[];
  expenses?: Pick<AdminExpense, "amount">[] | null;
  petty?: Pick<PettySheet, "total">[] | null;
  /** buying orders that wait for Ata */
  buying?: number | null;
  specials?: { waiting: number; amount: number } | null;
  escalations?: { items: { key: string; title: string; detail: string; href: string }[]; unread: string[] } | null;
};

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });
const monthName = (month: string) => `${MONTH_NAMES[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;

/** Decisions first, then money that is stuck, the biggest first. Pure. */
export function waitingLines(input: WaitingInput): Waiting {
  const lines: WaitingLine[] = [];
  const unread: string[] = [];
  const read = <T,>(value: T | null | undefined, name: string, then: (value: T) => void) => (value === null ? unread.push(name) : value !== undefined && then(value));
  read(input.targets, "sales targets", (months) => {
    const now = input.today.slice(0, 7);
    const next = monthStart(input.today, 1).slice(0, 7);
    if (!months[now] || !monthUsable(months[now])) lines.push({ key: `targets:${now}`, title: `No approved target for ${monthName(now)}`, detail: "The shops have nothing to be measured against", href: "/ceo/targets" });
    if (Number(input.today.slice(8)) >= TARGETS_DUE_DAY && !months[next]?.approved) lines.push({ key: `targets:${next}`, title: `Approve the targets for ${monthName(next)}`, detail: "The month cannot start without them", href: "/ceo/targets" });
    for (const month of [...(input.proposed ?? [])].sort()) {
      if (month >= now && !lines.some((line) => line.key === `targets:${month}`)) lines.push({ key: `proposed:${month}`, title: `New targets proposed for ${monthName(month)}`, detail: "They count only when you approve them", href: "/ceo/targets" });
    }
  });
  read(input.expenses, "admin expenses", (rows) => {
    if (rows.length) lines.push({ key: "expenses", title: `${rows.length} admin expense${rows.length === 1 ? "" : "s"} to approve`, detail: `Rs ${pkr.format(rows.reduce((sum, row) => sum + row.amount, 0))}`, href: "/admin-desk/expenses" });
  });
  read(input.petty, "petty cash sheets", (rows) => {
    if (rows.length) lines.push({ key: "petty", title: `${rows.length} petty cash sheet${rows.length === 1 ? "" : "s"} to approve`, detail: `Rs ${pkr.format(rows.reduce((sum, row) => sum + row.total, 0))}`, href: "/admin-desk/petty-cash" });
  });
  read(input.buying, "buying orders", (n) => {
    if (n) lines.push({ key: "buying", title: `${n} buying order${n === 1 ? "" : "s"} to approve`, detail: "Planning wrote a reason for each", href: "/ceo#buying" });
  });
  read(input.specials, "special discounts", (sum) => {
    if (sum.waiting) lines.push({ key: "specials", title: `${sum.waiting} special discount${sum.waiting === 1 ? "" : "s"} to review`, detail: `Rs ${pkr.format(sum.amount)} given this month`, href: "/outlets/special-discount" });
  });
  read(input.escalations, "the attention list", (list) => {
    for (const { key, title, detail, href } of list.items) lines.push({ key, title, detail, href });
    unread.push(...list.unread);
  });
  return { lines: lines.slice(0, WAITING_MAX), more: Math.max(0, lines.length - WAITING_MAX), unread, ceo: input.ceo };
}

/** Null when nothing is ever this person's to decide. */
export async function getWaiting(email: string): Promise<Waiting | null> {
  const ceo = canOpen(email, "ceo");
  const expenses = approvesExpenses(email);
  const petty = approvesPettySheets(email);
  if (!ceo && !expenses && !petty) return null;
  const today = pktToday();
  const [targets, waiting, sheets, buying, specials, escalations] = await Promise.all([
    ceo ? soon(readTargetsConfig()) : undefined,
    expenses ? soon(waitingEntries()) : undefined,
    petty ? soon(listPettySheets()).then((list) => list?.filter((sheet) => sheet.status === "waiting") ?? null) : undefined,
    ceo && isCeoApprover(email) ? soon(buyAsksForAta().then((b) => b.list.length)) : undefined,
    ceo ? soon(logSummary(today.slice(0, 7))) : undefined,
    ceo ? soon(getEscalations()) : undefined,
  ]);
  return waitingLines({ today, ceo, targets: targets && ((targets.months || {}) as Months), proposed: Object.keys(targets?.proposed || {}), expenses: waiting, petty: sheets, buying, specials, escalations });
}
