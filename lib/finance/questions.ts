// The finance questions register: questions to owners (Shoaib, Hafiz, Waqar and others) and their answers, kept
// against the question. Imported from the old data/app/questions.json (asked and answered through Aisha on WhatsApp).
// On the new app a question is typed here and the answer is recorded here. The message to the person asked goes through the
// WhatsApp outbox (lib/actions/finance-questions.ts). Pure functions.

import type { QuestionDoc, QuestionErrorCode } from "@/lib/types";

/** The next numeric id after the ones in use (the old register numbers questions Q1, Q2, ...). */
export function nextQuestionId(ids: string[]): string {
  const max = ids.reduce((m, id) => (/^\d+$/.test(id) ? Math.max(m, Number(id)) : m), 0);
  return String(max + 1);
}

export function readNewQuestion(input: { to_email: string; to_name: string; topic: string; text: string; context: string }):
  | { ok: true; value: { to_email: string; to_name: string; topic: string; text: string; context: string } }
  | { ok: false; error: QuestionErrorCode } {
  const to = input.to_email.trim().toLowerCase();
  if (!to) return { ok: false, error: "who" };
  const text = input.text.trim().slice(0, 2000);
  if (text.length < 10) return { ok: false, error: "text" };
  return {
    ok: true,
    value: { to_email: to, to_name: input.to_name.trim().slice(0, 80), topic: input.topic.trim().slice(0, 80), text, context: input.context.trim().slice(0, 300) },
  };
}

/** The fields shown on screen. Phone numbers and outbox details in imported rows are never shown. */
export function questionView(doc: QuestionDoc) {
  return {
    to: doc.to_name || doc.to_email || "—",
    asked_by: doc.asked_by || "",
    topic: doc.topic || "",
    text: doc.text || "",
    status: doc.status || "open",
    sent: doc.sent_at || "",
    answer: doc.answer || "",
    answered: [doc.answered_at?.slice(0, 16).replace("T", " "), doc.answered_by].filter(Boolean).join(" · "),
    reason: doc.failed_reason || doc.blocked_reason || "",
  };
}
