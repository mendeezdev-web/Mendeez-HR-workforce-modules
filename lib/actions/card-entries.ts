"use server";

import type { ReviewAction } from "@/lib/types";
import { redirect } from "next/navigation";
import { person } from "@/lib/access";
import { requireUser } from "@/lib/session";
import { invalidate } from "@/lib/services/cache";
import { pktToday } from "@/lib/services/dates";
import { addCard, addEntry, canEnterCard, canManageCards, canReviewCard, checkCard, checkInput, deleteCard, deleteEntry, editCard, editEntry, readEntries, reviewEntry } from "@/lib/live/card-entries";
import { userMessage } from "@/lib/services/errors";

// Where to go back to: only the two pages that show the entries, so a form can never redirect elsewhere.
function backOf(formData: FormData) {
  const b = String(formData.get("back") || "");
  return b.startsWith("/ecom?") || b === "/ecom" || b.startsWith("/finance/card") ? b : "/ecom?tab=cards";
}
// Own parameter names, so a message here never mixes with the page's other messages (the sheet upload's error/done).
function go(back: string, key: "error" | "done", msg: string): never {
  const url = new URL(back, "http://x");
  url.searchParams.delete("card_error");
  url.searchParams.delete("card_done");
  url.searchParams.set(key === "error" ? "card_error" : "card_done", msg.slice(0, 300));
  redirect(`${url.pathname}${url.search}#card-entries`);
}
const msg = (e: unknown) => (userMessage(e, "Could not save."));
const who = (email: string) => person(email)?.name || email;
const fields = (f: FormData) => ({
  kind: String(f.get("kind") || ""),
  d: String(f.get("d") || ""),
  desc: String(f.get("desc") || ""),
  usd: String(f.get("usd") || ""),
  pkr: String(f.get("pkr") || ""),
  note: String(f.get("note") || ""),
  card: String(f.get("card") || ""),
});
const cardFields = (f: FormData) => ({ name: String(f.get("name") || ""), card4: String(f.get("card4") || "") });
// The card summary feeds the App bill card on Site Health; drop its cache after any change.
const changed = () => invalidate("catalog:app-bill");

// The payment cards as saved now: an entry is checked against these, not against what the form was drawn with.
async function cardsNow(back: string) {
  try {
    return (await readEntries()).cards;
  } catch (e) {
    return go(back, "error", msg(e));
  }
}

async function manager(formData: FormData) {
  const email = await requireUser({ module: "ecom" });
  const back = backOf(formData);
  if (!canManageCards(email)) go(back, "error", "The cards are set up by the e-commerce team or finance. This login cannot change them.");
  return { email, back };
}

export async function addPayCardAction(formData: FormData) {
  const { email, back } = await manager(formData);
  const chk = checkCard(cardFields(formData));
  if ("error" in chk) go(back, "error", chk.error);
  try {
    await addCard(chk.ok, who(email));
  } catch (e) {
    go(back, "error", msg(e));
  }
  go(back, "done", `${chk.ok.name} ••${chk.ok.card4} added. Choose it on each top-up and spend.`);
}

export async function editPayCardAction(formData: FormData) {
  const { email, back } = await manager(formData);
  const chk = checkCard(cardFields(formData));
  if ("error" in chk) go(back, "error", chk.error);
  try {
    await editCard(String(formData.get("id") || ""), chk.ok, who(email));
  } catch (e) {
    go(back, "error", msg(e));
  }
  go(back, "done", `Card saved as ${chk.ok.name} ••${chk.ok.card4}.`);
}

export async function deletePayCardAction(formData: FormData) {
  const { email, back } = await manager(formData);
  try {
    await deleteCard(String(formData.get("id") || ""), who(email));
  } catch (e) {
    go(back, "error", msg(e));
  }
  // the page may be filtered to the card just removed
  const url = new URL(back, "http://x");
  url.searchParams.delete("card");
  go(`${url.pathname}${url.search}`, "done", "Card removed from the list.");
}

async function enterer(formData: FormData) {
  const email = await requireUser({ module: "ecom" });
  const back = backOf(formData);
  if (!canEnterCard(email)) go(back, "error", "Card entries are typed by the e-commerce team. This login cannot add or change them.");
  return { email, back };
}

export async function addCardEntryAction(formData: FormData) {
  const { email, back } = await enterer(formData);
  const chk = checkInput(fields(formData), pktToday(), await cardsNow(back));
  if ("error" in chk) go(back, "error", chk.error);
  let id = "";
  try {
    id = await addEntry(chk.ok, who(email), formData.get("confirm_double") === "yes", email);
  } catch (e) {
    go(back, "error", msg(e));
  }
  changed();
  go(back, "done", `Saved ${id}. Finance will review it.`);
}

export async function editCardEntryAction(formData: FormData) {
  const { email, back } = await enterer(formData);
  const id = String(formData.get("id") || "");
  const chk = checkInput(fields(formData), pktToday(), await cardsNow(back));
  if ("error" in chk) go(back, "error", `${id}: ${chk.error}`);
  try {
    await editEntry(id, chk.ok, who(email), email);
  } catch (e) {
    go(back, "error", msg(e));
  }
  changed();
  go(back, "done", `${id} updated.`);
}

export async function deleteCardEntryAction(formData: FormData) {
  const { email, back } = await enterer(formData);
  const id = String(formData.get("id") || "");
  try {
    await deleteEntry(id, who(email));
  } catch (e) {
    go(back, "error", msg(e));
  }
  changed();
  go(back, "done", `${id} deleted. Finance still sees it as deleted.`);
}

export async function reviewCardEntryAction(formData: FormData) {
  const email = await requireUser({ module: "ecom" });
  const back = backOf(formData);
  if (!canReviewCard(email)) go(back, "error", "Only finance reviews card entries.");
  const action = String(formData.get("action") || "") as ReviewAction;
  if (!["review", "reopen", "query"].includes(action)) go(back, "error", "Unknown review action.");
  const ids = formData.getAll("id").map(String).filter(Boolean).slice(0, 500);
  if (!ids.length) go(back, "error", "No entry chosen.");
  let n = 0, own = 0;
  try {
    ({ n, own } = await reviewEntry(ids, action, who(email), email, String(formData.get("question") || "")));
  } catch (e) {
    go(back, "error", msg(e));
  }
  const word = action === "review" ? "marked reviewed" : action === "reopen" ? "reopened for e-com to change" : "sent back with your question";
  go(back, "done", `${n} ${n === 1 ? "entry" : "entries"} ${word}.${own ? ` ${own} you entered or changed yourself left for somebody else.` : ""}`);
}
