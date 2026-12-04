"use server";

import { redirect } from "next/navigation";
import { person, requireModule } from "@/lib/access";
import { forgetTransport } from "@/lib/live/warehouse-transport";
import { getTrip, insertTrip, nextTripId, replaceTrip, type TripDoc } from "@/lib/records/transport";
import { pktToday } from "@/lib/services/dates";
import { TRIP_KINDS } from "@/lib/transport-rules";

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
