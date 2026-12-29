// The CEO goal box. Only audited accounts are measured against the goal: the ledger leaves most cost of sales out until the
// month is closed, so its profit against the goal said the goal was met when it was not. Pure: no I/O.
import type { AuditedMonth } from "@/lib/types";

export type GoalBox = {
  /** the latest closed month the audited accounts have; gap is the goal less its net (below zero: the goal was passed) */
  closed: { month: string; net: number; gap: number } | null;
  /** months that have ended since then and have no audited net yet, oldest first */
  waiting: string[];
  /** the month still open: it has no net and no gap */
  open: string;
};

const nextMonth = (m: string) => {
  const [y, n] = m.split("-").map(Number);
  return n === 12 ? `${y + 1}-01` : `${y}-${String(n + 1).padStart(2, "0")}`;
};

export function goalBox(goal: number, audited: AuditedMonth[], openMonth: string): GoalBox {
  const done = audited.filter((m) => m.month < openMonth && m.net != null).sort((a, b) => a.month.localeCompare(b.month));
  const last = done[done.length - 1];
  const waiting: string[] = [];
  if (last) for (let m = nextMonth(last.month); m < openMonth; m = nextMonth(m)) waiting.push(m);
  return { closed: last ? { month: last.month, net: last.net as number, gap: goal - (last.net as number) } : null, waiting, open: openMonth };
}
