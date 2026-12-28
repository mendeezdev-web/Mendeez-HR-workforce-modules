"use server";

// Notice board actions. Only the owner, HR, the CEO room and tech masters hold the "notices" module, and each action checks it again.
import { requireWrite } from "@/lib/access";
import { checkNotice } from "@/lib/notice";
import { pktToday } from "@/lib/services/dates";
import { userMessage } from "@/lib/services/errors";
import { addNotice, deleteNotice, editNotice, isNoticeId } from "@/lib/services/notices";

type Result = { error?: string };

/** Adds a notice, or changes the one named by `id`. */
export async function saveNoticeAction(formData: FormData): Promise<Result> {
  const email = await requireWrite("notices");
  const text = (name: string) => String(formData.get(name) ?? "");
  const id = text("id");
  if (id && !isNoticeId(id)) return { error: "Reload the page and try again." };
  const check = checkNotice({ title: text("title"), body: text("body"), pinned: text("pinned") === "yes", ends_on: text("ends_on") }, pktToday());
  if (!check.ok) return { error: check.error };
  try {
    await (id ? editNotice(id, check.value, email) : addNotice(check.value, email));
    return {};
  } catch (e) {
    return { error: userMessage(e, "The notice could not be saved. Try again in a minute.", 300, "notices") };
  }
}

export async function deleteNoticeAction(id: string): Promise<Result> {
  await requireWrite("notices");
  if (typeof id !== "string" || !isNoticeId(id)) return { error: "Reload the page and try again." };
  try {
    await deleteNotice(id);
    return {};
  } catch (e) {
    return { error: userMessage(e, "The notice could not be deleted. Try again in a minute.", 300, "notices") };
  }
}
