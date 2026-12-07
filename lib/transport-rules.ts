// What kinds of trip the warehouse can log. Plain data, shared by the form and the server action.

export const TRIP_KINDS = [
  { id: "shop", label: "To a shop" },
  { id: "production", label: "To a CMT unit" },
  { id: "manual", label: "Manual trip" },
  { id: "other", label: "Other" },
] as const;

// The rate card and vendor bills typed in the warehouse form. Pure: the form rows come in as text, and each rule returns
// either the clean value or the first error, in words the warehouse team can act on.

export const RATE_ROWS = 15;
export const BILL_LINE_ROWS = 20;
const MAX_RUPEES = 1_000_000;

export type RateRow = { destination: string; rate: string };
export type CleanRate = { destination: string; rate: number };

export type BillLineRow = { date: string; ref: string; destination: string; amount: string; note: string };
export type BillInput = { month: string; vendor: string; bill_no: string; bill_date: string; total: string; note: string; lines: BillLineRow[] };
export type CleanBillLine = { date: string; ref: string; destination: string; amount: number; note: string };
export type CleanBill = { month: string; vendor: string; bill_no: string; bill_date: string; total: number; note: string; lines: CleanBillLine[] };

/** Plain text from a form: no angle brackets, trimmed, capped. */
export function cleanText(value: string, max: number): string {
  return value.replace(/[<>]/g, "").trim().slice(0, max);
}

/** Whole rupees, 0 to a million. Commas are allowed. Null when the text is not that. */
export function wholeRupees(value: string): number | null {
  const text = value.replace(/,/g, "").trim();
  if (!/^\d{1,7}$/.test(text)) return null;
  const amount = Number(text);
  return amount <= MAX_RUPEES ? amount : null;
}

/** A date typed as YYYY-MM-DD that the calendar accepts. */
export function isDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  // Date.parse rolls 30 February into March, so check the parts come back unchanged.
  const [y, m, d] = value.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

/** The rate card. Blank rows are skipped, so emptying a row removes that destination. */
export function cleanRates(rows: RateRow[]): { ok: true; rates: CleanRate[] } | { ok: false; error: string } {
  const rates: CleanRate[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < rows.length; i++) {
    const destination = cleanText(rows[i].destination, 80);
    const rateText = rows[i].rate.trim();
    if (!destination && !rateText) continue;
    if (!destination) return { ok: false, error: `Rate row ${i + 1}: say the destination.` };
    const rate = wholeRupees(rateText);
    if (rate === null) return { ok: false, error: `Rate row ${i + 1}: the rate must be whole rupees, 0 or more.` };
    const name = destination.toLowerCase();
    if (seen.has(name)) return { ok: false, error: `Rate row ${i + 1}: ${destination} is already on the card.` };
    seen.add(name);
    rates.push({ destination, rate });
  }
  return { ok: true, rates };
}

/** A vendor bill with its lines. Blank lines are skipped. Each line needs a date, and a destination or a gate pass. */
export function cleanBill(input: BillInput): { ok: true; bill: CleanBill } | { ok: false; error: string } {
  if (!/^\d{4}-\d{2}$/.test(input.month)) return { ok: false, error: "Month must be YYYY-MM." };
  const vendor = cleanText(input.vendor, 80);
  if (!vendor) return { ok: false, error: "Say which transporter sent the bill." };
  const bill_no = cleanText(input.bill_no, 60);
  if (!bill_no) return { ok: false, error: "Enter the bill number." };
  const bill_date = input.bill_date.trim();
  if (bill_date && !isDay(bill_date)) return { ok: false, error: "The bill date must be a date, or blank." };
  const total = wholeRupees(input.total);
  if (total === null) return { ok: false, error: "The bill total must be whole rupees, 0 or more." };

  const lines: CleanBillLine[] = [];
  for (let i = 0; i < input.lines.length; i++) {
    const row = input.lines[i];
    const date = row.date.trim();
    const ref = cleanText(row.ref, 40).toUpperCase();
    const destination = cleanText(row.destination, 80);
    const amountText = row.amount.trim();
    if (!date && !ref && !destination && !amountText) continue;
    if (!isDay(date)) return { ok: false, error: `Line ${i + 1}: the date must be a date (YYYY-MM-DD).` };
    if (!destination && !ref) return { ok: false, error: `Line ${i + 1}: give the destination or the gate pass reference.` };
    const amount = wholeRupees(amountText);
    if (amount === null) return { ok: false, error: `Line ${i + 1}: the amount must be whole rupees, 0 or more.` };
    lines.push({ date, ref, destination, amount, note: cleanText(row.note, 200) });
  }
  if (lines.length === 0) return { ok: false, error: "Add at least one bill line." };
  return { ok: true, bill: { month: input.month, vendor, bill_no, bill_date, total, note: cleanText(input.note, 300), lines } };
}

// ---- Bill review: verify, dispute, paid, edit ----

export type BillActor = { canPay: boolean; canDispute: boolean };

/** Why a status change is refused, or null when it is allowed. Finance (canPay) verifies and pays; the warehouse or finance can dispute. */
export function billStatusError(current: string, target: string, note: string, actor: BillActor): string | null {
  if (target !== "verified" && target !== "disputed" && target !== "paid") return "Pick verified, disputed or paid.";
  if (current === "paid") return "A paid bill cannot change.";
  if (current === target) return `The bill is already ${target}.`;
  if (target === "disputed") {
    if (!actor.canDispute) return "Your login cannot dispute a bill.";
    if (!note.trim()) return "Say what is disputed.";
    return null;
  }
  if (!actor.canPay) return target === "verified" ? "Only finance can verify a bill." : "Only finance can mark a bill paid.";
  if (target === "paid" && current !== "verified") return "Verify the bill before marking it paid.";
  return null;
}

/** A paid bill is locked. Any other bill can be edited; an edit sends it back to draft so it is checked again. */
export function canEditBill(status: string): boolean {
  return status !== "paid";
}

// ---- Payment: what finance types when it marks a bill paid ----

export type PaymentInput = { paid_on: string; amount: string; ref: string };
export type CleanPayment = { paid_on: string; amount: number; ref: string };

/**
 * The payment of a bill for `month` (YYYY-MM), checked against `today` (PKT). The date is needed so the bank statement
 * can be matched; it cannot be in the future or before the bill's month. The amount is what left the bank, in whole
 * rupees above zero (it may differ from the payable figure: the table shows the difference). The reference is optional.
 */
export function cleanPayment(input: PaymentInput, month: string, today: string): { ok: true; payment: CleanPayment } | { ok: false; error: string } {
  const paid_on = input.paid_on.trim();
  if (!isDay(paid_on)) return { ok: false, error: "Enter the date the bill was paid (YYYY-MM-DD)." };
  if (paid_on > today) return { ok: false, error: "The payment date cannot be in the future." };
  if (/^\d{4}-\d{2}$/.test(month) && paid_on < `${month}-01`) return { ok: false, error: `The payment date cannot be before the bill's month (${month}).` };
  const amount = wholeRupees(input.amount);
  if (amount === null || amount <= 0) return { ok: false, error: "The amount paid must be whole rupees above zero." };
  return { ok: true, payment: { paid_on, amount, ref: cleanText(input.ref, 60) } };
}
