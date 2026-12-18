"use server";

// Feedback actions: anyone signed in sends feedback (their own account, so a read-only shop login may too); admins (the
// Users screen) set its status and reply.
import { redirect } from "next/navigation";
import { person } from "@/lib/access";
import { requireUser } from "@/lib/session";
import { addFeedback, answerFeedback, isFeedbackKind, isFeedbackStatus, ownShots, readsAllFeedback } from "@/lib/services/feedback";

function text(value: FormDataEntryValue | null, max: number) {
  return String(value ?? "").replace(/[<>]/g, "").replace(/[ \t]+/g, " ").trim().slice(0, max);
}

const known = new Set(["gone", "busy"]);
const failFlag = (e: unknown) => {
  const code = e instanceof Error ? e.message : "";
  if (known.has(code)) return `e=${code}`;
  console.warn("[feedback] save failed:", code || "unknown error");
  return "e=save";
};

export async function sendFeedbackAction(formData: FormData) {
  const email = await requireUser({ own: true });
  const kind = text(formData.get("kind"), 20);
  const body = text(formData.get("text"), 2000);
  const page = text(formData.get("page"), 200);
  if (!isFeedbackKind(kind)) redirect("/feedback?e=kind");
  if (body.replace(/\s/g, "").length < 5) redirect("/feedback?e=text");
  let flag = "ok=sent";
  try {
    const voice = text(formData.get("voice"), 40).replace(/[^A-Za-z ()-]/g, "");
    const shots = ownShots(email, String(formData.get("shots") ?? "").slice(0, 1000));
    await addFeedback({ email, name: person(email)?.name || email, kind, page: page.startsWith("/") ? page : "", text: body, ...(voice ? { voice } : {}), ...(shots.length ? { shots } : {}) });
  } catch (e) {
    flag = failFlag(e);
  }
  redirect(`/feedback?${flag}`);
}

export async function answerFeedbackAction(formData: FormData) {
  const email = await requireUser();
  if (!readsAllFeedback(email)) redirect("/feedback?e=forbidden");
  const status = text(formData.get("status"), 10);
  const back = text(formData.get("back"), 40);
  const keep = /^[a-z]*$/.test(back) && back ? `&show=${back}` : "";
  if (!isFeedbackStatus(status)) redirect(`/feedback?e=forbidden${keep}`);
  let flag = "ok=saved";
  try {
    await answerFeedback(text(formData.get("month"), 7), text(formData.get("id"), 20), status, text(formData.get("reply"), 1000), email);
  } catch (e) {
    flag = failFlag(e);
  }
  redirect(`/feedback?${flag}${keep}`);
}
