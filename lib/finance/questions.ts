// The finance questions register: questions to owners (Shoaib, Hafiz, Waqar and others) and their answers, kept
// against the question. Imported from the old data/app/questions.json (asked and answered through Aisha on WhatsApp).
// On the new app a question is typed here and the answer is recorded here; nothing is sent on WhatsApp. Pure functions.

export type QuestionDoc = {
  id: number | string;
  to_name?: string;
  to_email?: string;
  asked_by?: string;
  topic?: string;
  text?: string;
  context?: string;
  status?: string;
  sent_at?: string;
  send_after?: string;
  answer?: string;
  answered_at?: string;
  answered_by?: string;
  failed_reason?: string;
  blocked_reason?: string;
  withdrawn_at?: string;
  [key: string]: unknown;
};

export const QUESTION_ORDER: Record<string, number> = { open: 0, sent: 1, queued: 2, draft: 3, failed: 4, blocked: 5, answered: 6, withdrawn: 7 };

export const QUESTION_ERRORS = {
  who: "Choose who the question is for.",
  text: "Write the question (at least 10 characters).",
  answer: "Write the answer before saving it.",
  missing: "That question is no longer in the register.",
  changed: "Someone changed this question after you opened the page. Nothing was saved; read it again.",
  save: "The database did not answer. Nothing was saved.",
} as const;
export type QuestionErrorCode = keyof typeof QUESTION_ERRORS;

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
