// The finance questions register in app_questions: one row per question (id = the question number, status, the
// question in `doc`). Updates are compare-and-set on `version`. Server-only. Throws when Supabase cannot be read.
import { dbInsert, dbSelect, dbUpdate, eq } from "@/lib/api/db";
import { nextQuestionId, type QuestionDoc } from "@/lib/finance/questions";

const TABLE = "app_questions";

export type QuestionRow = { id: string; status: string; doc: QuestionDoc; version: number; updated_at: string };

export async function listQuestions(): Promise<QuestionRow[]> {
  return dbSelect<QuestionRow>(TABLE, "select=id,status,doc,version,updated_at");
}

/** Adds a question with the next free number. Retries once if two people add at the same moment. */
export async function addQuestion(doc: Omit<QuestionDoc, "id">, by: string): Promise<string> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const ids = (await dbSelect<{ id: string }>(TABLE, "select=id")).map((r) => r.id);
    const id = nextQuestionId(ids);
    try {
      await dbInsert(TABLE, [{ id, status: "open", doc: { ...doc, id: Number(id), status: "open" }, updated_by: by }]);
      return id;
    } catch (e) {
      if (attempt === 1) throw e;
    }
  }
  throw new Error("unreachable");
}

/** Changes one question at the version shown. False when it changed since (or no longer exists). */
export async function updateQuestion(id: string, version: number, change: (doc: QuestionDoc) => QuestionDoc, by: string): Promise<boolean> {
  const rows = await dbSelect<QuestionRow>(TABLE, `select=id,status,doc,version,updated_at&id=${eq(id)}&version=eq.${Number(version)}&limit=1`);
  if (rows.length !== 1) return false;
  const doc = change(rows[0].doc);
  const saved = await dbUpdate<{ id: string }>(TABLE, `id=${eq(id)}&version=eq.${Number(version)}`, { doc, status: String(doc.status ?? "open"), updated_by: by });
  return saved.length === 1;
}
