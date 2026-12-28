"use server";

import { BILL_LINE_ROWS, RATE_ROWS, TRIP_KINDS } from "@/lib/constants";
import type { BillDoc, BillHistory, BillLineRow, RateRow, TripDoc } from "@/lib/types";
import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import { canOpen, person, readOnly, requireWrite } from "@/lib/access";
import { readAppConfigRow, writeAppConfigIf } from "@/lib/live/app-config";
import { recordConfigChange } from "@/lib/live/config-history";
import { forgetTransport } from "@/lib/live/warehouse-transport";
import { getTrip, insertTrip, nextTripId, replaceTrip } from "@/lib/records/transport";
import { getTransportBill, insertTransportBill, replaceBillIf } from "@/lib/records/transport-bills";
import { requireUser } from "@/lib/session";
import { pktToday } from "@/lib/services/dates";
import { billStatusError, canEditBill, cleanBill, cleanPayment, cleanRates } from "@/lib/transport-rules";

function text(value: FormDataEntryValue | null, max: number) {
  return String(value ?? "").replace(/[<>]/g, "").trim().slice(0, max);
}

function isDay(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

/** Logs one trip. Charges are what the transporter charged, in rupees; 0 is allowed. */
export async function addTransportTrip(formData: FormData) {
  const email = await requireWrite("warehouse");
  const date = text(formData.get("date"), 10);
  const pickup = text(formData.get("pickup"), 80);
  const destination = text(formData.get("destination"), 80);
  const goods = text(formData.get("goods"), 160);
  const kind = text(formData.get("kind"), 20);
  const chargesRaw = text(formData.get("charges"), 10);
  const charges = chargesRaw === "" ? 0 : Number(chargesRaw);

  const valid =
    isDay(date) &&
    date <= pktToday() &&
    !!pickup &&
    !!destination &&
    !!goods &&
    TRIP_KINDS.some((k) => k.id === kind) &&
    Number.isInteger(charges) &&
    charges >= 0 &&
    charges <= 1_000_000;
  if (!valid) redirect("/warehouse/transport?e=1");

  const name = person(email)?.name || email.split("@")[0];
  try {
    const doc: TripDoc = {
      id: await nextTripId(),
      date,
      pickup,
      destination,
      goods,
      kind,
      gp_ref: text(formData.get("gp_ref"), 40).toUpperCase(),
      charges,
      vehicle: text(formData.get("vehicle"), 60),
      remarks: text(formData.get("remarks"), 160),
      by: email,
      by_name: name,
      at: new Date().toISOString(),
    };
    await insertTrip(doc);
  } catch {
    redirect("/warehouse/transport?e=2");
  }
  forgetTransport();
  redirect("/warehouse/transport?view=logged&saved=1");
}

/** Removes a logged trip. The row is kept and marked deleted with the reason, so the history stays. */
export async function removeTransportTrip(formData: FormData) {
  const email = await requireWrite("warehouse");
  const id = Math.round(Number(text(formData.get("id"), 10)));
  const reason = text(formData.get("reason"), 160);
  if (!Number.isInteger(id) || id <= 0) redirect("/warehouse/transport?view=logged&e=1");
  if (!reason) redirect("/warehouse/transport?view=logged&e=reason");

  let doc: TripDoc | null = null;
  try {
    doc = await getTrip(id);
  } catch {
    redirect("/warehouse/transport?view=logged&e=2");
  }
  if (!doc || doc.deleted) redirect("/warehouse/transport?view=logged&e=1");

  try {
    await replaceTrip({ ...doc!, deleted: { by: email, at: new Date().toISOString(), reason } });
  } catch {
    redirect("/warehouse/transport?view=logged&e=2");
  }
  forgetTransport();
  redirect("/warehouse/transport?view=logged&saved=1");
}

// The rate card and bill forms send their rows as rate_dest.<i>, rate_amount.<i> and line_<field>.<i>. Read them by index.
function rateRows(formData: FormData): RateRow[] {
  return Array.from({ length: RATE_ROWS }, (_, i) => ({
    destination: String(formData.get(`rate_dest.${i}`) ?? ""),
    rate: String(formData.get(`rate_amount.${i}`) ?? ""),
  }));
}

function billLineRows(formData: FormData): BillLineRow[] {
  return Array.from({ length: BILL_LINE_ROWS }, (_, i) => ({
    date: String(formData.get(`line_date.${i}`) ?? ""),
    ref: String(formData.get(`line_ref.${i}`) ?? ""),
    destination: String(formData.get(`line_destination.${i}`) ?? ""),
    amount: String(formData.get(`line_amount.${i}`) ?? ""),
    note: String(formData.get(`line_note.${i}`) ?? ""),
  }));
}

function billInput(formData: FormData) {
  return {
    month: String(formData.get("month") ?? ""),
    vendor: String(formData.get("vendor") ?? ""),
    bill_no: String(formData.get("bill_no") ?? ""),
    bill_date: String(formData.get("bill_date") ?? ""),
    total: String(formData.get("total") ?? ""),
    note: String(formData.get("note") ?? ""),
    lines: billLineRows(formData),
  };
}

function billPage(flag: string, message = "") {
  const extra = message ? `&m=${encodeURIComponent(message.slice(0, 200))}` : "";
  return `/warehouse/transport?view=bill&e=${flag}${extra}`;
}

/** Saves the agreed rate per destination. The whole card is replaced, and a card changed by someone else is refused. */
export async function setRateCard(formData: FormData) {
  const email = await requireWrite("warehouse");
  const cleaned = cleanRates(rateRows(formData));
  if (!cleaned.ok) redirect(billPage("rates", cleaned.error));

  let current: { value: unknown; updated_at: string } | null = null;
  try {
    current = await readAppConfigRow("transport_rates");
  } catch {
    redirect(billPage("2"));
  }
  const doc = { rates: cleaned.rates, updated_at: pktToday(), updated_by: email, at: new Date().toISOString() };
  let saved = false;
  try {
    saved = await writeAppConfigIf("transport_rates", doc, email, current?.updated_at ?? null);
  } catch {
    redirect(billPage("2"));
  }
  if (!saved) redirect(billPage("changed"));
  await recordConfigChange({ key: "transport_rates", by: email, screen: "transport-rates", before: current?.value ?? null, after: doc });
  forgetTransport();
  redirect("/warehouse/transport?view=bill&saved=1");
}

/** Records one vendor bill with its lines. Saved as a draft; the check against trips runs on the page. */
export async function addTransportBill(formData: FormData) {
  const email = await requireWrite("warehouse");
  const cleaned = cleanBill(billInput(formData));
  if (!cleaned.ok) redirect(billPage("bill", cleaned.error));

  const doc: BillDoc = {
    id: randomUUID(),
    ...cleaned.bill,
    lines: cleaned.bill.lines.map((line) => ({ ...line })),
    status: "draft",
    by: email,
    at: new Date().toISOString(),
    history: [],
  };
  try {
    await insertTransportBill(doc);
  } catch {
    redirect(billPage("2"));
  }
  forgetTransport();
  redirect("/warehouse/transport?view=bill&saved=1");
}

/** Saves a changed bill. A paid bill is locked. An edit sends the bill back to draft, so the check runs again. */
export async function updateTransportBill(formData: FormData) {
  const email = await requireWrite("warehouse");
  const id = text(formData.get("id"), 40);
  let current: BillDoc | null = null;
  try {
    current = await getTransportBill(id);
  } catch {
    redirect(billPage("2"));
  }
  if (!current) redirect(billPage("status", "That bill is not there any more."));
  if (!canEditBill(current.status)) redirect(billPage("status", "A paid bill cannot be edited."));

  const cleaned = cleanBill(billInput(formData));
  if (!cleaned.ok) redirect(billPage("bill", cleaned.error));

  const now = new Date().toISOString();
  const from = current.status;
  const history: BillHistory[] = [...(current.history ?? []), { from, to: "draft", by: email, at: now, note: "edited" }];
  const doc: BillDoc = { ...current, ...cleaned.bill, lines: cleaned.bill.lines.map((line) => ({ ...line })), status: "draft", updated_by: email, updated_at: now, history };
  let saved = false;
  try {
    saved = await replaceBillIf(id, from, doc);
  } catch {
    redirect(billPage("2"));
  }
  if (!saved) redirect(billPage("status", "Someone changed this bill at the same moment. Nothing was saved. Reload and try again."));
  forgetTransport();
  redirect("/warehouse/transport?view=bill&saved=1");
}

/**
 * Verifies, disputes or marks paid a bill. Finance verifies and pays (with the date, amount and reference of the payment);
 * the warehouse or finance can dispute with a note. Every change is kept in the bill's history with who made it and when.
 * A form with back=finance returns to /finance/transport for its month instead of the warehouse page.
 */
export async function setBillStatus(formData: FormData) {
  const email = await requireUser({ module: "warehouse" });
  const fromFinance = text(formData.get("back"), 10) === "finance";
  const backMonth = text(formData.get("month"), 7);
  const fail = (flag: string, message = ""): never => {
    if (!fromFinance) redirect(billPage(flag, message));
    const m = /^\d{4}-\d{2}$/.test(backMonth) ? `&month=${backMonth}` : "";
    redirect(`/finance/transport?e=${flag}${m}${message ? `&m=${encodeURIComponent(message.slice(0, 200))}` : ""}`);
  };
  const writes = !readOnly(email);
  const actor = { canPay: writes && canOpen(email, "finance"), canDispute: writes && (canOpen(email, "finance") || canOpen(email, "warehouse")) };
  if (!actor.canDispute) fail("status", "Your login cannot change bills.");
  const id = text(formData.get("id"), 40);
  const target = text(formData.get("status"), 20);
  const note = text(formData.get("note"), 300);

  let current: BillDoc | null = null;
  try {
    current = await getTransportBill(id);
  } catch {
    fail("2");
  }
  if (!current) return fail("status", "That bill is not there any more.");
  const error = billStatusError(current.status, target, note, actor);
  if (error) fail("status", error);

  // Marking paid records the payment, so the bank statement can be matched to it.
  let payment: { paid_on: string; paid_amount: number; paid_ref: string } | null = null;
  if (target === "paid") {
    const checked = cleanPayment(
      { paid_on: text(formData.get("paid_on"), 10), amount: text(formData.get("amount"), 12), ref: text(formData.get("ref"), 60) },
      String(current.month ?? ""),
      pktToday(),
    );
    if (!checked.ok) return fail("status", checked.error);
    payment = { paid_on: checked.payment.paid_on, paid_amount: checked.payment.amount, paid_ref: checked.payment.ref };
  }

  const now = new Date().toISOString();
  const from = current.status;
  const history: BillHistory[] = [...(current.history ?? []), { from, to: target, by: email, at: now, note }];
  const doc: BillDoc = { ...current, ...(payment ?? {}), status: target, status_by: email, status_at: now, status_note: note, history };
  let saved = false;
  try {
    saved = await replaceBillIf(id, from, doc);
  } catch {
    fail("2");
  }
  if (!saved) fail("status", "Someone changed this bill at the same moment. Nothing was saved. Reload and try again.");
  forgetTransport();
  if (fromFinance) redirect(`/finance/transport?saved=1${/^\d{4}-\d{2}$/.test(backMonth) ? `&month=${backMonth}` : ""}`);
  redirect("/warehouse/transport?view=bill&saved=1");
}
