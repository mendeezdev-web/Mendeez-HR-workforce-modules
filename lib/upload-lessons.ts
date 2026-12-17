// Lessons the product checker is taught. An approver who is not happy with a batch writes one sentence; the next
// sheet is checked with the latest lessons added to the checker's rules. Pure, so the rules can be tested.

export const UPLOAD_LESSONS_KEY = "upload_lessons";
export const UPLOAD_LESSONS_KEEP = 200;
export const UPLOAD_LESSONS_SENT = 40;

export type UploadLesson = { id: number; at: string; by: string; batch: number; text: string };
export type UploadLessonsDoc = { next_id: number; lessons: UploadLesson[] };

const clean = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

export function lessonsDoc(raw: unknown): UploadLessonsDoc {
  const d = raw && typeof raw === "object" ? (raw as Partial<UploadLessonsDoc>) : {};
  const lessons = Array.isArray(d.lessons) ? d.lessons.filter((l) => l && typeof l.text === "string") : [];
  const top = lessons.reduce((m, l) => Math.max(m, Number(l.id) || 0), 0);
  return { next_id: Math.max(Number(d.next_id) || 1, top + 1), lessons };
}

export function addLesson(doc: UploadLessonsDoc, entry: { by: string; batch: number; text: string; at: string }): { ok: true; doc: UploadLessonsDoc } | { ok: false; error: "short" } {
  const text = clean(entry.text, 300);
  if (text.replace(/[^\p{L}\p{N}]/gu, "").length < 5) return { ok: false, error: "short" };
  const lesson: UploadLesson = { id: doc.next_id, at: entry.at, by: entry.by, batch: entry.batch, text };
  return { ok: true, doc: { next_id: doc.next_id + 1, lessons: [...doc.lessons, lesson].slice(-UPLOAD_LESSONS_KEEP) } };
}

/** The lines added to the checker's rules: the latest lessons only, so the prompt stays short. */
export function lessonsForChecker(doc: UploadLessonsDoc): string[] {
  return doc.lessons.slice(-UPLOAD_LESSONS_SENT).map((l) => `- ${l.text}`);
}
