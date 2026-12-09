"use server";

import { CARD_BACK } from "@/lib/constants";
import type { CardVerdict } from "@/lib/types";
import { redirect } from "next/navigation";
import { requireModule } from "@/lib/access";
import { answerMerchant, markSeen, NeedsAck, uploadRows } from "@/lib/live/card-ledger";

const fail = (msg: string): never => redirect(`${CARD_BACK}?error=${encodeURIComponent(msg)}`);

// The browser has already cut the sheet down to plain rows (see card-sheet.ts) and sends them as JSON.
export async function uploadCardSheetAction(formData: FormData) {
  const email = await requireModule("finance");
  let rows: unknown;
  try {
    rows = JSON.parse(String(formData.get("rows") || "[]"));
  } catch {
    fail("The sheet could not be read. Choose the file again.");
  }
  const balanceRaw = String(formData.get("balance") || "");
  const balance = balanceRaw === "" ? null : Number(balanceRaw);
  if (balance !== null && !(Number.isFinite(balance) && Math.abs(balance) < 10_000_000)) fail("The balance is not a plain number.");
  try {
    await uploadRows(rows, balance, email, formData.get("ack") === "yes");
  } catch (e) {
    if (e instanceof NeedsAck) fail(e.message);
    fail(e instanceof Error ? e.message.slice(0, 300) : "Upload failed.");
  }
  redirect(`${CARD_BACK}?done=uploaded`);
}

export async function answerMerchantAction(formData: FormData) {
  await requireModule("finance");
  const verdict = String(formData.get("verdict") || "") as CardVerdict;
  try {
    await answerMerchant(String(formData.get("raw") || ""), verdict);
  } catch (e) {
    fail(e instanceof Error ? e.message : "Could not save the answer.");
  }
  redirect(CARD_BACK);
}

export async function markSeenAction(formData: FormData) {
  const email = await requireModule("finance");
  try {
    await markSeen(String(formData.get("id") || ""), email);
  } catch (e) {
    fail(e instanceof Error ? e.message : "Could not save.");
  }
  redirect(CARD_BACK);
}
