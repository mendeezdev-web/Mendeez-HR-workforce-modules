"use server";

import { redirect } from "next/navigation";
import { EDIT_PHOTOS_PAGE } from "@/lib/constants";
import { requireModule } from "@/lib/access";
import { rebuildEditPage, switchEditAuto } from "@/lib/live/edit-page";

const go = (key: "ok" | "error", text: string): never => redirect(`${EDIT_PHOTOS_PAGE}?${key}=${encodeURIComponent(text)}`);

// Switch the automatic rebuild of /pages/the-edit on or off (Ata only, checked in switchEditAuto).
export async function switchEditAutoAction(formData: FormData) {
  const email = await requireModule("creative");
  const on = formData.get("to") === "on";
  if (on && formData.get("confirm") !== "yes") go("error", "Tick the box first: the job on the laptop and this app must never both rebuild the page.");
  const wrong = await switchEditAuto(email, on);
  if (wrong) go("error", wrong.error);
  go("ok", on ? "The rebuild from this app is on." : "The rebuild from this app is off.");
}

// Put the newest photos on the page now, for when the rebuild after an upload failed.
export async function rebuildEditPageAction() {
  const email = await requireModule("creative");
  const result = await rebuildEditPage(email);
  if (result.ok) go("ok", result.message);
  else go("error", result.error);
}
