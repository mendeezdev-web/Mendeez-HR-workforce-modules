// The rules of a cheque entry and of the picture reader's answer. Pure, so they can be tested on their own.
import { CHEQUE_AHEAD_DAYS, CHEQUE_VENDOR_MAX } from "@/lib/constants";
import { addDays } from "@/lib/services/dates";
import type { ChequeFields, ChequeRead } from "@/lib/types";

const realDate = (s: string) => {
  if (!/^20\d{2}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + "T00:00:00Z");
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};

const vendorText = (s: string) => s.replace(/[<>]/g, "").replace(/\s+/g, " ").trim();

/** "Rs 1,250,000/-" to 1250000. Null when it is not a plain amount above zero. */
function amountOf(s: string): number | null {
  const plain = s.replace(/^\s*(?:rs\.?|pkr)/i, "").replace(/\/?[-=]\s*$/, "").replace(/[,\s]/g, "");
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(plain)) return null;
  return Number(plain) || null;
}

export function checkCheque(input: { issue_date: string; vendor: string; amount: string }, today: string): { ok: true; value: ChequeFields } | { ok: false; error: string } {
  const issue_date = input.issue_date.trim();
  if (!realDate(issue_date)) return { ok: false, error: "Enter the cheque issue date." };
  if (issue_date > addDays(today, CHEQUE_AHEAD_DAYS)) return { ok: false, error: "The issue date is more than a year ahead. Check the year." };
  const vendor = vendorText(input.vendor);
  if (vendor.length < 2) return { ok: false, error: "Enter the vendor name." };
  if (vendor.length > CHEQUE_VENDOR_MAX) return { ok: false, error: `The vendor name can be at most ${CHEQUE_VENDOR_MAX} letters.` };
  const amount = amountOf(input.amount);
  if (amount === null) return { ok: false, error: "Enter the cheque amount in rupees, above zero." };
  return { ok: true, value: { issue_date, vendor, amount } };
}

/** The reader's answer as form values. Anything missing or not valid is left empty for the person to type. */
export function parseChequeRead(text: string): ChequeRead {
  let raw: Record<string, unknown> = {};
  try {
    const found: unknown = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
    if (found && typeof found === "object") raw = found as Record<string, unknown>;
  } catch {
    // not JSON: every box stays empty
  }
  const date = typeof raw.issue_date === "string" ? raw.issue_date.trim() : "";
  const amount = typeof raw.amount === "string" || typeof raw.amount === "number" ? amountOf(String(raw.amount)) : null;
  return {
    issue_date: realDate(date) ? date : "",
    vendor: typeof raw.vendor === "string" ? vendorText(raw.vendor).slice(0, CHEQUE_VENDOR_MAX) : "",
    amount: amount === null ? "" : String(amount),
  };
}

/** Count and rupees of the cheques not cleared, and of the cleared ones. */
export function chequeTotals(rows: { amount: number; cleared: boolean }[]) {
  const sum = (cleared: boolean) => {
    const list = rows.filter((r) => r.cleared === cleared);
    return { count: list.length, amount: list.reduce((t, r) => t + r.amount, 0) };
  };
  return { open: sum(false), cleared: sum(true) };
}
