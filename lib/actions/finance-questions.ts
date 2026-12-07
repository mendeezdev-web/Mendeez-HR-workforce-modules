"use server";

import { redirect } from "next/navigation";
import { person, requireModule } from "@/lib/access";
import { readNewQuestion } from "@/lib/finance/questions";
import { addQuestion, updateQuestion } from "@/lib/records/questions";

const PAGE = "/finance/questions";

// Adds a question to the register. Finance module only. Nothing is sent: the owner is told in person or by message.
export async function askQuestion(formData: FormData) {
  const email = await requireModule("finance");
  const f = (k: string) => String(formData.get(k) ?? "");
  const to = person(f("to_email"));
  const result = readNewQuestion({ to_email: to?.active ? to.email : "", to_name: to?.name || "", topic: f("topic"), text: f("text"), context: f("context") });
  if (!result.ok) redirect(`${PAGE}?e=${result.error}#ask`);
  let id: string;
  try {
    id = await addQuestion({ ...result.value, asked_by: person(email)?.name || email, asked_at: new Date().toISOString() }, email);
  } catch {
    redirect(`${PAGE}?e=save#ask`);
  }
  redirect(`${PAGE}?ok=asked&q=${id}#q-${id}`);
}

// Records the owner's answer against a question.
export async function answerQuestion(formData: FormData) {
  const email = await requireModule("finance");
  const id = String(formData.get("id") ?? "");
  const version = Number(formData.get("version"));
  const answer = String(formData.get("answer") ?? "").trim().slice(0, 4000);
  if (!/^[\w-]{1,40}$/.test(id) || !Number.isInteger(version)) redirect(PAGE);
  if (!answer) redirect(`${PAGE}?e=answer&q=${id}#q-${id}`);
  let saved: boolean;
  try {
    saved = await updateQuestion(id, version, (doc) => ({ ...doc, answer, answered_at: new Date().toISOString(), answered_by: person(email)?.name || email, status: "answered" }), email);
  } catch {
    redirect(`${PAGE}?e=save&q=${id}#q-${id}`);
  }
  redirect(saved ? `${PAGE}?ok=answered&q=${id}#q-${id}` : `${PAGE}?e=changed&q=${id}#q-${id}`);
}

// Withdraws a question that is no longer needed. It stays in the register, marked withdrawn.
export async function withdrawQuestion(formData: FormData) {
  const email = await requireModule("finance");
  const id = String(formData.get("id") ?? "");
  const version = Number(formData.get("version"));
  if (!/^[\w-]{1,40}$/.test(id) || !Number.isInteger(version)) redirect(PAGE);
  let saved: boolean;
  try {
    saved = await updateQuestion(id, version, (doc) => ({ ...doc, status: "withdrawn", withdrawn_at: new Date().toISOString(), withdrawn_by: email }), email);
  } catch {
    redirect(`${PAGE}?e=save&q=${id}#q-${id}`);
  }
  redirect(saved ? `${PAGE}?ok=withdrawn&q=${id}#q-${id}` : `${PAGE}?e=changed&q=${id}#q-${id}`);
}
