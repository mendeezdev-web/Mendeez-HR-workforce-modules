"use server";

import { PRODUCT_CHECKS, UPLOADER_PAGE } from "@/lib/constants";
import { redirect } from "next/navigation";
import { mayJudgeProducts, requireUploader } from "@/lib/uploader-access";
import { checkSheet, createDrafts, publishBatch, removeDraftPhoto, sendBack, sendForApproval } from "@/lib/live/product-uploader";
import { person } from "@/lib/access";
import { readAppConfigRow, writeAppConfigIf } from "@/lib/live/app-config";
import { UPLOAD_LESSONS_KEY, addLesson, lessonsDoc, type UploadLessonsDoc } from "@/lib/upload-lessons";
import { UPLOAD_REJECTIONS_KEY, REJECT_ERROR_TEXT, rejectBatch, rejectionsDoc, type UploadRejectionsDoc } from "@/lib/upload-rejections";
import { getBatch } from "@/lib/live/product-uploader";
import { recordConfigChange } from "@/lib/live/config-history";

// Check a pasted sheet. Writes nothing to Shopify (the AI checker, which runs on Gemini, only reads the sheet).
export async function checkSheetAction(formData: FormData) {
  const email = await requireUploader();
  const result = await checkSheet(String(formData.get("sheet") || ""), email, String(formData.get("label") || ""));
  if ("error" in result) redirect(`${UPLOADER_PAGE}?error=${encodeURIComponent(result.error)}`);
  redirect(`${UPLOADER_PAGE}?batch=${result.id}`);
}

// Create DRAFT products for the ready rows. Needs the explicit confirm box to be ticked.
export async function createDraftsAction(formData: FormData) {
  const email = await requireUploader();
  const id = Number(formData.get("batch"));
  if (formData.get("confirm") !== "yes") redirect(`${UPLOADER_PAGE}?batch=${id}&error=${encodeURIComponent("Tick the confirm box to create the drafts.")}`);
  const result = await createDrafts(id, email);
  if ("error" in result) redirect(`${UPLOADER_PAGE}?batch=${id}&error=${encodeURIComponent(result.error)}`);
  redirect(`${UPLOADER_PAGE}?batch=${id}`);
}

// Take one photo off a draft. The photo itself stays in the store's files.
export async function removeDraftPhotoAction(formData: FormData) {
  const email = await requireUploader();
  const id = Number(formData.get("batch")) || 0;
  const wrong = await removeDraftPhoto(email, { batch: id, position: Number(formData.get("position")), photo: String(formData.get("photo") || "") });
  redirect(`${UPLOADER_PAGE}?batch=${id}${wrong ? `&error=${encodeURIComponent(wrong.error)}` : ""}`);
}

// Send the drafts of a batch to Sufyan. Nothing changes on the website.
export async function sendForApprovalAction(formData: FormData) {
  const email = await requireUploader();
  const id = Number(formData.get("batch")) || 0;
  const wrong = await sendForApproval(id, email);
  redirect(`${UPLOADER_PAGE}?batch=${id}${wrong ? `&error=${encodeURIComponent(wrong.error)}` : "&sent=1"}`);
}

// Give a batch back with what is wrong. The drafts stay, and it can be sent again.
export async function sendBackAction(formData: FormData) {
  const email = await requireUploader();
  const id = Number(formData.get("batch")) || 0;
  const wrong = mayJudgeProducts(email) ? await sendBack(id, String(formData.get("reason") ?? "")) : { error: "Only the approver can send a batch back." };
  redirect(`${UPLOADER_PAGE}?batch=${id}${wrong ? `&error=${encodeURIComponent(wrong.error)}` : "&sent=back"}`);
}

// Approve the ticked products and put them on the website (Sufyan only, checked in publishBatch and again in the engine).
export async function publishBatchAction(formData: FormData) {
  const email = await requireUploader();
  const id = Number(formData.get("batch"));
  const result = await publishBatch(id, email, {
    picks: formData.getAll("pick").map((p) => ({ position: Number(p), seen: String(formData.get(`seen-${p}`) || "") })),
    checks: Object.keys(PRODUCT_CHECKS).filter((c) => formData.get(`check-${c}`) === "yes"),
  });
  if ("error" in result) redirect(`${UPLOADER_PAGE}?batch=${id}&error=${encodeURIComponent(result.error)}`);
  redirect(`${UPLOADER_PAGE}?batch=${id}&done=${result.published}`);
}

// Reject a batch (approvers only): it is closed, with the reason, so no drafts are made and nothing is published from it.
// Sufyan and Ata may reject. Drafts already in Shopify stay drafts. With the box ticked the reason also becomes a lesson for the checker.
export async function rejectBatchAction(formData: FormData) {
  const email = await requireUploader();
  const id = Number(formData.get("batch")) || 0;
  const back = (flag: string): never => redirect(`${UPLOADER_PAGE}?batch=${id}&${flag}`);
  if (!mayJudgeProducts(email)) back(`error=${encodeURIComponent("Only the approvers can reject a batch.")}`);
  const batch = await getBatch(id);
  if (!batch) back(`error=${encodeURIComponent("Batch not found.")}`);
  let row: Awaited<ReturnType<typeof readAppConfigRow<UploadRejectionsDoc>>>;
  try {
    row = await readAppConfigRow<UploadRejectionsDoc>(UPLOAD_REJECTIONS_KEY);
  } catch {
    return back(`error=${encodeURIComponent("The rejections could not be read. Try again.")}`);
  }
  const at = new Date(Date.now() + 5 * 3600 * 1000).toISOString().replace("T", " ").slice(0, 19);
  const reason = String(formData.get("reason") ?? "");
  const name = person(email)?.name || email;
  const result = rejectBatch(rejectionsDoc(row?.value), batch!, name, at, reason);
  if (!result.ok) return back(`error=${encodeURIComponent(REJECT_ERROR_TEXT[result.error])}`);
  let wrote = false;
  try {
    wrote = await writeAppConfigIf<UploadRejectionsDoc>(UPLOAD_REJECTIONS_KEY, result.doc, email, row?.updated_at ?? null);
  } catch {
    return back(`error=${encodeURIComponent("The rejection could not be saved. Nothing was changed.")}`);
  }
  if (!wrote) return back(`error=${encodeURIComponent("Someone else changed the rejections a moment ago. Open the batch again.")}`);
  await recordConfigChange({ key: UPLOAD_REJECTIONS_KEY, by: email, screen: "ecom-ops/uploader", before: row?.value ?? null, after: result.doc });
  if (formData.get("teach") === "yes") {
    try {
      const lessons = await readAppConfigRow<UploadLessonsDoc>(UPLOAD_LESSONS_KEY);
      const added = addLesson(lessonsDoc(lessons?.value), { by: name, batch: id, text: reason, at });
      if (added.ok) await writeAppConfigIf<UploadLessonsDoc>(UPLOAD_LESSONS_KEY, added.doc, email, lessons?.updated_at ?? null);
    } catch {
      // the batch is rejected either way; the lesson can be written by hand below
    }
  }
  return back("rejected=1");
}

// Teach the checker. An approver writes what was wrong with a batch; the next sheet is checked with it in the rules.
// It changes nothing in Shopify and does not stop a batch from being published.
export async function teachCheckerAction(formData: FormData) {
  const email = await requireUploader();
  const id = Number(formData.get("batch")) || 0;
  const back = (flag: string): never => redirect(`${UPLOADER_PAGE}?${id ? `batch=${id}&` : ""}${flag}`);
  if (!mayJudgeProducts(email)) back(`error=${encodeURIComponent("Only the approvers can teach the checker.")}`);
  let row: Awaited<ReturnType<typeof readAppConfigRow<UploadLessonsDoc>>>;
  try {
    row = await readAppConfigRow<UploadLessonsDoc>(UPLOAD_LESSONS_KEY);
  } catch {
    return back(`error=${encodeURIComponent("The lessons could not be read. Try again.")}`);
  }
  const at = new Date(Date.now() + 5 * 3600 * 1000).toISOString().replace("T", " ").slice(0, 19);
  const result = addLesson(lessonsDoc(row?.value), { by: person(email)?.name || email, batch: id, text: String(formData.get("lesson") ?? ""), at });
  if (!result.ok) return back(`error=${encodeURIComponent("Write the lesson in a full sentence.")}`);
  let wrote = false;
  try {
    wrote = await writeAppConfigIf<UploadLessonsDoc>(UPLOAD_LESSONS_KEY, result.doc, email, row?.updated_at ?? null);
  } catch {
    wrote = false;
  }
  if (!wrote) return back(`error=${encodeURIComponent("The lesson was not saved (someone saved at the same moment). Try again.")}`);
  back("taught=1");
}
