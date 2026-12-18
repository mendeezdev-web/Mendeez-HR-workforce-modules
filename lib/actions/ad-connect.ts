"use server";

// Disconnect a TikTok / Snapchat ad account from Marketing > Ad accounts (connecting goes through /api/oauth/<channel>/start).
import { redirect } from "next/navigation";
import { canOpen, shopLock } from "@/lib/access";
import { disconnect, isAdChannel } from "@/lib/live/ad-connect";
import { requireUser } from "@/lib/session";

export async function disconnectAdAction(formData: FormData) {
  const email = await requireUser();
  const id = String(formData.get("channel") || "");
  if (!canOpen(email, "marketing") || shopLock(email) || !isAdChannel(id)) redirect("/marketing?view=connect&e=connect-forbidden");
  let flag = `ok=disconnected-${id}`;
  try {
    await disconnect(id, email);
  } catch {
    flag = "e=connect-failed";
  }
  redirect(`/marketing?view=connect&${flag}`);
}
