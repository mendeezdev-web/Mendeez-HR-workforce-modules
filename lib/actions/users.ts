"use server";

import { SESSION_COOKIE } from "@/lib/constants";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { person, requireModule } from "@/lib/access";
import { requireUser } from "@/lib/session";
import { readSessionId } from "@/lib/services/auth";
import { endSessions } from "@/lib/services/user-activity";
import { saveProfile } from "@/lib/services/user-profiles";
import { userMessage } from "@/lib/services/errors";

// The Users screen (module "users") and My profile (every signed-in person, for their own account only).
// Each action checks who is asking itself, not only the page that shows the form.

function personHref(email: string, extra: string) {
  return `/users/${encodeURIComponent(email)}?${extra}`;
}

function fields(formData: FormData) {
  const out: Record<string, string> = {};
  for (const [k, v] of formData.entries()) if (typeof v === "string" && !k.startsWith("$") && k !== "email") out[k] = v;
  return out;
}

async function mySid() {
  const jar = await cookies();
  return readSessionId(jar.get(SESSION_COOKIE)?.value);
}

/** Users screen: end one session (`sid`) or every open session (`all`) of a person. */
export async function endUserSessionsAction(formData: FormData) {
  const by = await requireModule("users");
  const email = String(formData.get("email") || "").trim().toLowerCase();
  const tab = String(formData.get("tab") || "sessions");
  if (!person(email)) redirect("/users?e=unknown");
  const sid = String(formData.get("sid") || "");
  // Ending your own current session here would sign you out mid-click; My profile has "sign out other devices".
  const keep = await mySid();
  let n = 0;
  try {
    n = await endSessions(email, by, sid ? { ids: [sid], keep } : { keep });
  } catch {
    redirect(personHref(email, `tab=${tab}&e=end`));
  }
  redirect(personHref(email, `tab=${tab}&ended=${n}`));
}

/** Users screen: save any profile field of a person. */
export async function saveUserProfileAction(formData: FormData) {
  const by = await requireModule("users");
  const email = String(formData.get("email") || "").trim().toLowerCase();
  if (!person(email)) redirect("/users?e=unknown");
  try {
    await saveProfile(email, fields(formData), by, false);
  } catch (e) {
    redirect(personHref(email, `tab=profile&e=${encodeURIComponent(userMessage(e, "save"))}`));
  }
  redirect(personHref(email, "tab=profile&ok=1"));
}

/** My profile: save the fields a person may set on their own. */
export async function saveMyProfileAction(formData: FormData) {
  const email = await requireUser({ own: true });
  try {
    await saveProfile(email, fields(formData), email, true);
  } catch (e) {
    redirect(`/profile?e=${encodeURIComponent(userMessage(e, "save"))}`);
  }
  redirect("/profile?ok=1");
}

/** My profile: end every other open session of mine (a lost phone, a shared computer), or one of them. */
export async function endMyOtherSessionsAction(formData: FormData) {
  const email = await requireUser({ own: true });
  const keep = await mySid();
  const sid = String(formData.get("sid") || "");
  let n = 0;
  try {
    n = await endSessions(email, email, sid ? { ids: [sid], keep } : { keep });
  } catch {
    redirect("/profile?e=end");
  }
  redirect(`/profile?ended=${n}`);
}

