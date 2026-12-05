"use server";

import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import { person, requireModule } from "@/lib/access";
import { readAppConfigRow, writeAppConfigIf } from "@/lib/live/app-config";
import { forgetTransport } from "@/lib/live/warehouse-transport";
import { getTrip, insertTrip, nextTripId, replaceTrip, type TripDoc } from "@/lib/records/transport";
import { insertTransportBill, type BillDoc } from "@/lib/records/transport-bills";
import { pktToday } from "@/lib/services/dates";
import { BILL_LINE_ROWS, RATE_ROWS, TRIP_KINDS, cleanBill, cleanRates, type BillLineRow, type RateRow } from "@/lib/transport-rules";

function text(value: FormDataEntryValue | null, max: number) {
  return String(value ?? "").replace(/[<>]/g, "").trim().slice(0, max);
}

function isDay(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

/** Logs one trip. Charges are what the transporter charged, in rupees; 0 is allowed. */
export async function addTransportTrip(formData: FormData) {
  const email = await requireModule("warehouse");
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
  const email = await requireModule("warehouse");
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

function billPage(flag: string, message = "") {
  const extra = message ? `&m=${encodeURIComponent(message.slice(0, 200))}` : "";
  return `/warehouse/transport?view=bill&e=${flag}${extra}`;
}

/** Saves the agreed rate per destination. The whole card is replaced, and a card changed by someone else is refused. */
export async function setRateCard(formData: FormData) {
  const email = await requireModule("warehouse");
  const cleaned = cleanRates(rateRows(formData));
  if (!cleaned.ok) redirect(billPage("rates", cleaned.error));

  let current: { updated_at: string } | null = null;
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
  forgetTransport();
  redirect("/warehouse/transport?view=bill&saved=1");
}

/** Records one vendor bill with its lines. Saved as a draft; the check against trips runs on the page. */
export async function addTransportBill(formData: FormData) {
  const email = await requireModule("warehouse");
  const cleaned = cleanBill({
    month: String(formData.get("month") ?? ""),
    vendor: String(formData.get("vendor") ?? ""),
    bill_no: String(formData.get("bill_no") ?? ""),
    bill_date: String(formData.get("bill_date") ?? ""),
    total: String(formData.get("total") ?? ""),
    note: String(formData.get("note") ?? ""),
    lines: billLineRows(formData),
  });
  if (!cleaned.ok) redirect(billPage("bill", cleaned.error));

  const doc: BillDoc = {
    id: randomUUID(),
    ...cleaned.bill,
    lines: cleaned.bill.lines.map((line) => ({ ...line })),
    status: "draft",
    by: email,
    at: new Date().toISOString(),
  };
  try {
    await insertTransportBill(doc);
  } catch {
    redirect(billPage("2"));
  }
  forgetTransport();
  redirect("/warehouse/transport?view=bill&saved=1");
}
