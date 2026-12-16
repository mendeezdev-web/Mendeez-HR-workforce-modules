"use server";

import { redirect } from "next/navigation";
import { requireModule } from "@/lib/access";
import { saveUser, setUserActive } from "@/lib/access-store";
import { getConfig } from "@/lib/config";
import { userMessage } from "@/lib/services/errors";

// Every action here checks the access screen itself, not only the page that shows the form.

export async function saveUserAction(formData: FormData) {
  const by = await requireModule("access");
  try {
    await saveUser(
      {
        email: String(formData.get("email") || ""),
        name: String(formData.get("name") || ""),
        role: String(formData.get("role") || ""),
        shop: String(formData.get("shop") || "") === "head" ? "" : String(formData.get("shop") || ""),
        active: formData.get("active") !== "off",
      },
      by,
    );
  } catch (e) {
    const reason = userMessage(e, "save");
    redirect(`/access?e=${encodeURIComponent(reason)}`);
  }
  redirect("/access?ok=1");
}

export async function setActiveAction(formData: FormData) {
  const by = await requireModule("access");
  const email = String(formData.get("email") || "");
  const active = String(formData.get("active") || "") === "on";
  if (getConfig().ownerEmail === email.trim().toLowerCase()) {
    redirect("/access?e=owner");
  }
  try {
    await setUserActive(email, active, by);
  } catch {
    redirect("/access?e=save");
  }
  redirect("/access?ok=1");
}
