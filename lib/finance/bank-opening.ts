// Opening balances of the banks (app_config bank_opening): typed by finance, or brought across from the old dashboard. Pure.
import { BANKS } from "@/lib/constants";
import type { BankId, BankOpenings, Opening } from "@/lib/types";
import { isDay } from "./bank-recon";

const label = (b: BankId) => BANKS.find((x) => x.id === b)?.short ?? b;

/** One typed or imported opening. The balance is what the bank held at the start of that day; a minus is an overdraft. */
export function checkOpening(bank: BankId, date: string, amount: unknown, source: string, today: string): { ok: true; opening: Opening } | { ok: false; error: string } {
  if (!isDay(date)) return { ok: false, error: `${label(bank)}: pick the date of the opening balance.` };
  if (date > today) return { ok: false, error: `${label(bank)}: the opening date cannot be in the future.` };
  const t = String(amount ?? "").replace(/[,\s]/g, "");
  if (!/^-?\d+(\.\d{1,2})?$/.test(t)) return { ok: false, error: `${label(bank)}: type the opening balance as a number.` };
  if (Math.abs(Number(t)) > 10_000_000_000) return { ok: false, error: `${label(bank)}: that balance looks like a typing mistake.` };
  return { ok: true, opening: { date, amount: Number(t), source: source.replace(/\s+/g, " ").trim().slice(0, 120) } };
}

const same = (a: Opening, b: Opening) => a.date === b.date && a.amount === b.amount;

/** The old dashboard's openings against the ones kept here: only a bank with none here is filled; a different one is shown and left alone. */
export function planOpenings(old: unknown, have: BankOpenings, today: string): { add: BankOpenings; differ: { bank: BankId; old: Opening; here: Opening }[]; bad: string[] } {
  const add: BankOpenings = {}, differ: { bank: BankId; old: Opening; here: Opening }[] = [], bad: string[] = [];
  for (const b of BANKS) {
    const o = old && typeof old === "object" ? (old as Record<string, Partial<Opening> | undefined>)[b.id] : undefined;
    if (!o) continue;
    const res = checkOpening(b.id, String(o.date ?? ""), o.amount, `old dashboard${o.source ? `: ${o.source}` : ""}`, today);
    const here = have[b.id];
    if (!res.ok) bad.push(res.error);
    else if (!here) add[b.id] = res.opening;
    else if (!same(here, res.opening)) differ.push({ bank: b.id, old: res.opening, here });
  }
  return { add, differ, bad };
}
