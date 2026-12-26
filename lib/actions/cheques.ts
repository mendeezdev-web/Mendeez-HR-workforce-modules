"use server";

// Cheque actions (Cheques). Only the logins in CHEQUE_EDITORS may use them, and each one checks again here:
// hiding the buttons is not the lock.
import { MAX_SLIP_BYTES } from "@/lib/constants";
import { requireWrite } from "@/lib/access";
import { checkCheque } from "@/lib/cheque";
import { checkPhoto } from "@/lib/records/photo-files";
import { addCheque, editCheque, editsCheques, isChequeId, readCheque, setChequeCleared } from "@/lib/services/cheques";
import { pktToday } from "@/lib/services/dates";
import { userMessage } from "@/lib/services/errors";
import type { ChequeRead } from "@/lib/types";

type Result = { error?: string };

const FORBIDDEN = "Only Waqar can add or change cheques.";
const NOT_SAVED = "The cheque could not be saved. Try again in a minute.";

/** The picture in the form, null when there is none. Throws when it is not a small JPEG. */
async function photoIn(formData: FormData): Promise<Buffer | null> {
  const file = formData.get("photo");
  if (!(file instanceof File) || !file.size) return null;
  const bytes = Buffer.from(await file.arrayBuffer());
  const refused = bytes.length > MAX_SLIP_BYTES ? "The photo is too large." : checkPhoto(file.type, bytes);
  if (refused) throw new Error(refused);
  return bytes;
}

export async function readChequeAction(formData: FormData): Promise<{ read: ChequeRead } | { error: string }> {
  const email = await requireWrite("cheques");
  if (!editsCheques(email)) return { error: FORBIDDEN };
  try {
    const photo = await photoIn(formData);
    if (!photo) return { error: "Choose a photo." };
    return { read: await readCheque(photo) };
  } catch (e) {
    console.warn("[cheques] photo not read:", e instanceof Error ? e.message : "unknown error");
    return { error: "The photo could not be read. Type the details below; the photo is still kept with the cheque." };
  }
}

export async function saveChequeAction(formData: FormData): Promise<Result> {
  const email = await requireWrite("cheques");
  if (!editsCheques(email)) return { error: FORBIDDEN };
  const text = (name: string) => String(formData.get(name) ?? "");
  const id = text("id");
  if (!isChequeId(id)) return { error: "Reload the page and try again." };
  const check = checkCheque({ issue_date: text("issue_date"), vendor: text("vendor"), amount: text("amount") }, pktToday());
  if (!check.ok) return { error: check.error };
  try {
    await (text("mode") === "edit" ? editCheque : addCheque)(id, check.value, await photoIn(formData), email);
    return {};
  } catch (e) {
    return { error: userMessage(e, NOT_SAVED, 300, "cheques") };
  }
}

export async function setChequeClearedAction(id: string, cleared: boolean): Promise<Result> {
  const email = await requireWrite("cheques");
  if (!editsCheques(email)) return { error: FORBIDDEN };
  if (typeof id !== "string" || !isChequeId(id) || typeof cleared !== "boolean") return { error: "Reload the page and try again." };
  try {
    await setChequeCleared(id, cleared, email);
    return {};
  } catch (e) {
    return { error: userMessage(e, NOT_SAVED, 300, "cheques") };
  }
}
