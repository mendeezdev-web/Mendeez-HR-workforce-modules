"use server";

import { FINANCE_QUESTIONS_PAGE } from "@/lib/constants";
import { redirect } from "next/navigation";
import { person, requireFinanceWrite } from "@/lib/access";
import { readNewQuestion } from "@/lib/finance/questions";
import { addQuestion, updateQuestion } from "@/lib/records/questions";
import { queueWhatsApp } from "@/lib/whatsapp/outbox";

// Adds a question to the register. Finance module only. A message to the person asked goes to the WhatsApp outbox, which
// sends only when Ata has turned sending on; the question is saved either way.
export async function askQuestion(formData: FormData) {
  const email = await requireFinanceWrite();
  const f = (k: string) => String(formData.get(k) ?? "");
  const to = person(f("to_email"));
  const result = readNewQuestion({ to_email: to?.active ? to.email : "", to_name: to?.name || "", topic: f("topic"), text: f("text"), context: f("context") });
  if (!result.ok) redirect(`${FINANCE_QUESTIONS_PAGE}?e=${result.error}#ask`);
  const asker = person(email)?.name || email;
  let id: string;
  try {
    id = await addQuestion({ ...result.value, asked_by: asker, asked_at: new Date().toISOString() }, email);
  } catch {
    redirect(`${FINANCE_QUESTIONS_PAGE}?e=save#ask`);
  }
  const { to_email, to_name, topic, text } = result.value;
  await queueWhatsApp({
    type: "question",
    key: id,
    body: `Question ${id} from ${asker}${topic ? `, about ${topic}` : ""}:\n${text}\n\nReply to this message to answer.`,
    by: email,
    person: { email: to_email, name: to_name },
    about: { kind: "question", id },
  });
  redirect(`${FINANCE_QUESTIONS_PAGE}?ok=asked&q=${id}#q-${id}`);
}

// Records the owner's answer against a question.
export async function answerQuestion(formData: FormData) {
  const email = await requireFinanceWrite();
  const id = String(formData.get("id") ?? "");
  const version = Number(formData.get("version"));
  const answer = String(formData.get("answer") ?? "").trim().slice(0, 4000);
  if (!/^[\w-]{1,40}$/.test(id) || !Number.isInteger(version)) redirect(FINANCE_QUESTIONS_PAGE);
  if (!answer) redirect(`${FINANCE_QUESTIONS_PAGE}?e=answer&q=${id}#q-${id}`);
  let saved: boolean;
  try {
    saved = await updateQuestion(id, version, (doc) => ({ ...doc, answer, answered_at: new Date().toISOString(), answered_by: person(email)?.name || email, status: "answered" }), email);
  } catch {
    redirect(`${FINANCE_QUESTIONS_PAGE}?e=save&q=${id}#q-${id}`);
  }
  redirect(saved ? `${FINANCE_QUESTIONS_PAGE}?ok=answered&q=${id}#q-${id}` : `${FINANCE_QUESTIONS_PAGE}?e=changed&q=${id}#q-${id}`);
}

// Withdraws a question that is no longer needed. It stays in the register, marked withdrawn.
export async function withdrawQuestion(formData: FormData) {
  const email = await requireFinanceWrite();
  const id = String(formData.get("id") ?? "");
  const version = Number(formData.get("version"));
  if (!/^[\w-]{1,40}$/.test(id) || !Number.isInteger(version)) redirect(FINANCE_QUESTIONS_PAGE);
  let saved: boolean;
  try {
    saved = await updateQuestion(id, version, (doc) => ({ ...doc, status: "withdrawn", withdrawn_at: new Date().toISOString(), withdrawn_by: email }), email);
  } catch {
    redirect(`${FINANCE_QUESTIONS_PAGE}?e=save&q=${id}#q-${id}`);
  }
  redirect(saved ? `${FINANCE_QUESTIONS_PAGE}?ok=withdrawn&q=${id}#q-${id}` : `${FINANCE_QUESTIONS_PAGE}?e=changed&q=${id}#q-${id}`);
}
