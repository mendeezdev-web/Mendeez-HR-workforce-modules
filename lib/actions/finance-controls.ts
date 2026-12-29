"use server";

import { ACTIONS_FINANCE_CONTROLS_KEY, FINANCE_CONTROLS_PAGE, TEAMS } from "@/lib/constants";
import type { ControlReviewDoc } from "@/lib/types";
import { redirect } from "next/navigation";
import { directory, person, requireFinanceWrite } from "@/lib/access";
import { readControlReviews, saveControlReviews } from "@/lib/records/control-reviews";
import { addTask } from "@/lib/records/tasks";

function back(card: string, code: string): never {
  redirect(`${FINANCE_CONTROLS_PAGE}?r=${code}&c=${encodeURIComponent(card)}#card-${card}`);
}

/** Reads the review document, applies `change`, saves at the version read. Retries once if someone saved in between. */
async function update(email: string, change: (doc: ControlReviewDoc) => ControlReviewDoc): Promise<"ok" | "save"> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const current = await readControlReviews();
      const doc = change(structuredClone(current?.doc ?? {}));
      if (await saveControlReviews(doc, current?.version ?? 0, email)) return "ok";
    } catch {
      return "save";
    }
  }
  return "save";
}

function ownerEmail() {
  return directory().find((p) => p.role === "owner")?.email ?? "";
}

// Marks a card reviewed with a note of what was checked. Finance module only.
export async function reviewCard(formData: FormData) {
  const email = await requireFinanceWrite();
  const card = String(formData.get("card") ?? "");
  const note = String(formData.get("note") ?? "").trim().slice(0, 500);
  if (!ACTIONS_FINANCE_CONTROLS_KEY.test(card)) redirect(FINANCE_CONTROLS_PAGE);
  if (!note) back(card, "note");
  const name = person(email)?.name || email;
  const result = await update(email, (doc) => ({
    ...doc,
    cards: { ...(doc.cards ?? {}), [card]: { reviewed_at: new Date().toISOString(), reviewed_by: email, reviewed_by_name: name, note } },
  }));
  back(card, result === "ok" ? "reviewed" : "save");
}

// Escalates a card to the owner: logged on the card and added to the owner's tasks as high priority.
// Nothing is sent on WhatsApp from here.
export async function escalateCard(formData: FormData) {
  const email = await requireFinanceWrite();
  const card = String(formData.get("card") ?? "");
  const title = String(formData.get("title") ?? "").slice(0, 120);
  const value = String(formData.get("value") ?? "").slice(0, 400);
  const note = String(formData.get("note") ?? "").trim().slice(0, 500);
  if (!ACTIONS_FINANCE_CONTROLS_KEY.test(card)) redirect(FINANCE_CONTROLS_PAGE);
  const owner = ownerEmail();
  try {
    await addTask({ title: `Escalated: ${title}${note ? `: ${note}` : ""}`, team: "finance", owner: owner || "Ata", due: "", priority: "high" }, email);
  } catch {
    back(card, "save");
  }
  const name = person(email)?.name || email;
  const result = await update(email, (doc) => ({
    ...doc,
    escalations: [...(doc.escalations ?? []), { at: new Date().toISOString(), by: email, by_name: name, card, title, value, note }].slice(-200),
  }));
  back(card, result === "ok" ? "escalated" : "save");
}

// Turns a card into a task for a named person.
export async function assignCard(formData: FormData) {
  const email = await requireFinanceWrite();
  const card = String(formData.get("card") ?? "");
  const title = String(formData.get("title") ?? "").slice(0, 120);
  const to = String(formData.get("to") ?? "").trim().toLowerCase();
  const team = String(formData.get("team") ?? "");
  const what = String(formData.get("what") ?? "").trim().slice(0, 120);
  const due = String(formData.get("due") ?? "");
  const status = String(formData.get("status") ?? "");
  if (!ACTIONS_FINANCE_CONTROLS_KEY.test(card)) redirect(FINANCE_CONTROLS_PAGE);
  if (!to || !person(to)?.active) back(card, "who");
  if (!(TEAMS as readonly string[]).includes(team)) back(card, "team");
  if (!what) back(card, "what");
  try {
    await addTask({ title: `${title}: ${what}`, team, owner: to, due, priority: status === "red" ? "high" : "medium" }, email);
  } catch {
    back(card, "save");
  }
  back(card, "assigned");
}
