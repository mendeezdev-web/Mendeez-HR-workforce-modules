// Rejecting an uploader batch. An approver who does not want a batch to go to the website says so with a reason; the
// batch is then closed: no drafts can be made from it and nothing in it can be published. The batch row keeps its old
// status (the table has no place for a reason), so the rejections are kept in one document, keyed by batch number.
// Drafts already made in Shopify stay drafts; they are not deleted from here. A live batch cannot be rejected.
// Pure, so the rules can be tested.

export const UPLOAD_REJECTIONS_KEY = "upload_rejections";

export type UploadRejection = { by: string; at: string; reason: string };
export type UploadRejectionsDoc = { batches: Record<string, UploadRejection> };

export const REJECT_REASON_MIN = 8;

const clean = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

export function rejectionsDoc(raw: unknown): UploadRejectionsDoc {
  const d = raw && typeof raw === "object" ? (raw as { batches?: unknown }) : {};
  const batches: Record<string, UploadRejection> = {};
  if (d.batches && typeof d.batches === "object") {
    for (const [id, r] of Object.entries(d.batches as Record<string, Partial<UploadRejection>>)) {
      if (r && typeof r.reason === "string") batches[id] = { by: clean(r.by, 80), at: clean(r.at, 30), reason: clean(r.reason, 400) };
    }
  }
  return { batches };
}

export const rejectionOf = (doc: UploadRejectionsDoc, batch: number): UploadRejection | null => doc.batches[String(batch)] ?? null;

export type RejectError = "status" | "again" | "reason";

export function rejectBatch(doc: UploadRejectionsDoc, batch: { id: number; status: string }, by: string, at: string, reason: string): { ok: true; doc: UploadRejectionsDoc } | { ok: false; error: RejectError } {
  if (batch.status === "live") return { ok: false, error: "status" };
  if (rejectionOf(doc, batch.id)) return { ok: false, error: "again" };
  const text = clean(reason, 400);
  if (text.replace(/[^\p{L}\p{N}]/gu, "").length < REJECT_REASON_MIN) return { ok: false, error: "reason" };
  return { ok: true, doc: { batches: { ...doc.batches, [String(batch.id)]: { by, at, reason: text } } } };
}

export const REJECT_ERROR_TEXT: Record<RejectError, string> = {
  status: "A batch that is already live cannot be rejected.",
  again: "This batch is already rejected.",
  reason: "Say why in a full sentence, so Sufyan knows what to fix.",
};

/** The status a person sees: "rejected" wins over the stored one. */
export const shownStatus = (stored: string, rejected: boolean) => (rejected ? "rejected" : stored);
