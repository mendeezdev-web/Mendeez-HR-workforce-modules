"use server";

// Marketing > Ad accounts: disconnect a directly connected account (connecting goes through /api/oauth/<channel>/start),
// and the Supermetrics API key and its per-channel query settings.
import { redirect } from "next/navigation";
import { canOpen, shopLock } from "@/lib/access";
import { disconnect, forgetLiveAdFigures, isAdChannel } from "@/lib/live/ad-connect";
import { removeSupermetricsKey, saveSupermetricsKey, saveSupermetricsSource } from "@/lib/live/supermetrics";
import { requireUser } from "@/lib/session";

export async function disconnectAdAction(formData: FormData) {
  const email = await requireUser({ module: "marketing" });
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

// ---- Supermetrics (an API key, not a sign-in) ----

async function marketingEditor() {
  const email = await requireUser({ module: "marketing" });
  if (!canOpen(email, "marketing") || shopLock(email)) redirect("/marketing?view=connect&e=connect-forbidden");
  return email;
}

export async function saveSupermetricsKeyAction(formData: FormData) {
  const email = await marketingEditor();
  const key = String(formData.get("key") || "").trim();
  if (key.length < 20 || key.length > 400 || /\s/.test(key)) redirect("/marketing?view=connect&e=sm-key");
  let flag = "ok=sm-saved";
  try {
    await saveSupermetricsKey(key, email);
    forgetLiveAdFigures();
  } catch {
    flag = "e=connect-failed";
  }
  redirect(`/marketing?view=connect&${flag}`);
}

export async function removeSupermetricsKeyAction() {
  const email = await marketingEditor();
  let flag = "ok=sm-removed";
  try {
    await removeSupermetricsKey(email);
    forgetLiveAdFigures();
  } catch {
    flag = "e=connect-failed";
  }
  redirect(`/marketing?view=connect&${flag}`);
}

const FIELD = /^[A-Za-z0-9_.\-]{1,80}$/;

export async function saveSupermetricsSourceAction(formData: FormData) {
  const email = await marketingEditor();
  const id = String(formData.get("channel") || "");
  if (!isAdChannel(id)) redirect("/marketing?view=connect&e=connect-forbidden");
  const v = (k: string) => String(formData.get(k) || "").trim();
  const src = { on: formData.get("on") === "on", ds_id: v("ds_id"), ds_user: v("ds_user"), spend: v("spend"), purchases: v("purchases"), revenue: v("revenue"), currency: v("currency") };
  if (![src.ds_id, src.spend, src.purchases, src.revenue].every((x) => FIELD.test(x)) || (src.ds_user && src.ds_user.length > 120) || !["", "PKR", "USD"].includes(src.currency)) redirect("/marketing?view=connect&e=sm-bad");
  let flag = "ok=sm-source";
  try {
    await saveSupermetricsSource(id, src, email);
    forgetLiveAdFigures();
  } catch {
    flag = "e=connect-failed";
  }
  redirect(`/marketing?view=connect&${flag}`);
}
