// GiftKarte receivable. Customers pay part of a bill with a GiftKarte card; GiftKarte pays that part to us monthly
// against a statement (Ata, 2026-10-11). The till gives the redemptions per month; finance records the statement and
// the payment per month on the Working capital screen. Pure functions.
//
// Status rules are the old screen's (finance-dashboard/lib/finance_v2.js giftkarteRows): paid when paid covers the
// gift part; red when the statement differs from the till by more than Rs 1; otherwise open, amber after
// `amber_days_after_month` days past the month end and red after `red_days_after_month`.

export type GiftkarteMonth = { month: string; bills: number; net_pkr: number; gift_pkr: number };

export type GiftkarteSettlement = {
  month: string;
  statement_pkr: number | null;
  paid_pkr: number | null;
  paid_date: string;
  reference: string;
  note: string;
};

export type GiftkarteRules = { amber_days_after_month: number; red_days_after_month: number };
export const GIFTKARTE_DEFAULT_RULES: GiftkarteRules = { amber_days_after_month: 30, red_days_after_month: 60 };

export type GiftkarteLevel = "paid" | "running" | "open" | "amber" | "red";

export type GiftkarteRow = GiftkarteMonth & {
  settlement: GiftkarteSettlement | null;
  paid: number;
  open: number;
  age: number;
  level: GiftkarteLevel;
  status: string;
};

/** First day of the month after `month` (YYYY-MM). */
function nextMonthStart(month: string) {
  const [y, m] = month.split("-").map(Number);
  return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
}

function daysBetween(from: string, to: string) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);
}

export function giftkarteRows(
  months: GiftkarteMonth[],
  settlements: GiftkarteSettlement[],
  today: string,
  rules: GiftkarteRules = GIFTKARTE_DEFAULT_RULES,
): { rows: GiftkarteRow[]; outstanding: number; recorded: number } {
  const byMonth = new Map(settlements.map((s) => [s.month, s]));
  const rows = [...months]
    .sort((a, b) => b.month.localeCompare(a.month))
    .map((m) => {
      const s = byMonth.get(m.month) ?? null;
      const paid = s?.paid_pkr ?? 0;
      const open = m.gift_pkr - paid;
      const age = daysBetween(nextMonthStart(m.month), today);
      let level: GiftkarteLevel;
      let status: string;
      if (m.gift_pkr > 0 && paid >= m.gift_pkr) {
        level = "paid";
        status = "paid";
      } else if (s && s.statement_pkr != null && Math.abs(s.statement_pkr - m.gift_pkr) > 1) {
        level = "red";
        status = "statement differs from the till";
      } else if (age < 0) {
        level = "running";
        status = "month running";
      } else {
        level = age > rules.red_days_after_month ? "red" : age > rules.amber_days_after_month ? "amber" : "open";
        status = `open ${age} days after the month`;
      }
      return { ...m, settlement: s, paid, open, age, level, status };
    });
  return {
    rows,
    outstanding: rows.reduce((t, r) => t + Math.max(0, r.open), 0),
    recorded: settlements.length,
  };
}

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export const GIFTKARTE_ERRORS = {
  month: "Choose a month of redemptions.",
  statement: "The statement amount must be a whole number of rupees, or blank.",
  paid: "The amount paid must be a whole number of rupees, or blank.",
  date: "The payment date must be a date, and is needed when an amount was paid.",
  empty: "Enter at least the statement amount or the amount paid.",
  changed: "Someone saved this month after you opened the page. Nothing was saved; check the figures and try again.",
  save: "The database did not answer. Nothing was saved.",
} as const;
export type GiftkarteErrorCode = keyof typeof GIFTKARTE_ERRORS;

function amount(raw: string): number | null | "bad" {
  const t = raw.replace(/[,\s]/g, "");
  if (!t) return null;
  if (!/^\d+$/.test(t)) return "bad";
  return Number(t);
}

/** Validates the settlement form. Whole rupees only; a payment needs its date. */
export function readGiftkarteForm(input: {
  month: string;
  statement_pkr: string;
  paid_pkr: string;
  paid_date: string;
  reference: string;
  note: string;
}): { ok: true; value: GiftkarteSettlement } | { ok: false; error: GiftkarteErrorCode } {
  const month = input.month.trim();
  if (!MONTH.test(month)) return { ok: false, error: "month" };
  const statement = amount(input.statement_pkr);
  if (statement === "bad") return { ok: false, error: "statement" };
  const paid = amount(input.paid_pkr);
  if (paid === "bad") return { ok: false, error: "paid" };
  if (statement == null && paid == null) return { ok: false, error: "empty" };
  const date = input.paid_date.trim();
  if (date && !DAY.test(date)) return { ok: false, error: "date" };
  if (paid != null && paid > 0 && !date) return { ok: false, error: "date" };
  return {
    ok: true,
    value: {
      month,
      statement_pkr: statement,
      paid_pkr: paid,
      paid_date: date,
      reference: input.reference.trim().slice(0, 120),
      note: input.note.trim().slice(0, 500),
    },
  };
}

/** Applies a new entry over the stored one: a blank field in the new entry keeps the stored value. */
export function mergeSettlement(prev: GiftkarteSettlement | null, next: GiftkarteSettlement): GiftkarteSettlement {
  if (!prev) return next;
  return {
    month: next.month,
    statement_pkr: next.statement_pkr ?? prev.statement_pkr,
    paid_pkr: next.paid_pkr ?? prev.paid_pkr,
    paid_date: next.paid_date || prev.paid_date,
    reference: next.reference || prev.reference,
    note: next.note || prev.note,
  };
}
