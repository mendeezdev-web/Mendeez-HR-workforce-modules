// The E-com Ops desk by role. Customer names and phones are cut out of what the server returns, not hidden on the screen.
//   team     calls customers: sees names and phones, records outcomes and issues
//   finance  chases couriers: sees names and phones on courier parcels only, records nothing on the desk
//   ceo      Ata, and the login that checks the pages (pay_viewer): sees names and phones, records nothing
//   view     everyone else who opens the desk: orders and figures, no customer
import { DESK_FINANCE_ROLES, DESK_TEAM_ROLES } from "@/lib/constants";
import type { Board, BoardRow, DeskLevel, OpsOrder } from "@/lib/types";
import { person } from "@/lib/access";
import { holdsPower, isCeoApprover } from "@/lib/powers";

export function deskLevel(email: string): DeskLevel {
  if (isCeoApprover(email)) return "ceo";
  const me = person(email);
  if (!me || !me.active || me.shop) return "view";
  if (me.role === "owner" || holdsPower(email, "pay_viewer")) return "ceo";
  return DESK_TEAM_ROLES.has(me.role) ? "team" : DESK_FINANCE_ROLES.has(me.role) ? "finance" : "view";
}

/** What a download holds: the login that only checks the pages reads names and phones on the screen, not in a file. */
export const fileLevel = (email: string): DeskLevel => (holdsPower(email, "pay_viewer") ? "view" : deskLevel(email));

/** Names and phones on order lists. */
export const seesCustomers = (level: DeskLevel) => level === "team" || level === "ceo";
/** Names and phones on courier parcels. */
export const seesParcelCustomers = (level: DeskLevel) => seesCustomers(level) || level === "finance";

const noContact = <T extends { contact: string; phone: string }>(row: T): T => ({ ...row, contact: "", phone: "" });

export function boardFor(board: Board, level: DeskLevel): Board {
  if (seesCustomers(level)) return board;
  const rows = (list: BoardRow[]) => list.map(noContact);
  return {
    ...board,
    kpi: { ...board.kpi, late: rows(board.kpi.late) },
    cards: board.cards.map((c) => ({ ...c, rows: rows(c.rows) })),
    courierShips: seesParcelCustomers(level) ? board.courierShips : board.courierShips.map(noContact),
  };
}

export function ordersFor<T extends Record<"confirm" | "dispatch" | "stop" | "refunds" | "cod", OpsOrder[]>>(data: T, level: DeskLevel): T {
  if (seesCustomers(level)) return data;
  return { ...data, confirm: data.confirm.map(noContact), dispatch: data.dispatch.map(noContact), stop: data.stop.map(noContact), refunds: data.refunds.map(noContact), cod: data.cod.map(noContact) };
}

/** A download without its name and phone columns, for a level that may not have them. */
export function dropContactColumns(head: readonly string[], body: unknown[][]): [string[], unknown[][]] {
  const keep = head.map((h, i) => (h === "name" || h === "phone" ? -1 : i)).filter((i) => i >= 0);
  return [keep.map((i) => head[i]), body.map((r) => keep.map((i) => r[i]))];
}
