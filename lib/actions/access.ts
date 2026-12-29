"use server";

import { redirect } from "next/navigation";
import { person, requireModule } from "@/lib/access";
import { mayGrant } from "@/lib/access-grants";
import { saveUser, setUserActive } from "@/lib/access-store";
import { getConfig } from "@/lib/config";
import { logAccessChange } from "@/lib/services/access-log";
import { userMessage } from "@/lib/services/errors";

// Every action here checks the access screen itself, not only the page that shows the form.

export async function saveUserAction(formData: FormData) {
  const by = await requireModule("access");
  const email = String(formData.get("email") || "").trim().toLowerCase();
  const role = String(formData.get("role") || "");
  const before = person(email);
  if (before?.role === "owner") redirect("/access?e=owner");
  if (!mayGrant({ email: by, role: person(by)?.role || "" }, before?.role ?? null, role)) redirect("/access?e=owner-only");
  try {
    await saveUser(
      {
        email,
        name: String(formData.get("name") || ""),
        role,
        shop: String(formData.get("shop") || "") === "head" ? "" : String(formData.get("shop") || ""),
        active: formData.get("active") !== "off",
      },
      by,
    );
  } catch (e) {
    const reason = userMessage(e, "save");
    redirect(`/access?e=${encodeURIComponent(reason)}`);
  }
  await logAccessChange(email, by, "access", before);
  redirect("/access?ok=1");
}

export async function setActiveAction(formData: FormData) {
  const by = await requireModule("access");
  const email = String(formData.get("email") || "").trim().toLowerCase();
  const active = String(formData.get("active") || "") === "on";
  if (getConfig().ownerEmail === email) {
    redirect("/access?e=owner");
  }
  const before = person(email);
  if (!mayGrant({ email: by, role: person(by)?.role || "" }, before?.role ?? null, null)) redirect("/access?e=owner-only");
  try {
    await setUserActive(email, active, by);
  } catch {
    redirect("/access?e=save");
  }
  await logAccessChange(email, by, "access", before);
  redirect("/access?ok=1");
}
