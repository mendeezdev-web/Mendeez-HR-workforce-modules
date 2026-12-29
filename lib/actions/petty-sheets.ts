"use server";

// Petty cash sheet actions (Admin > Petty Cash). Head office sends an Excel sheet or entries typed or read from pictures, and
// may edit or delete its own sheet until it is decided; only Ata Sb (APPROVERS)
// approves it, rejects it or sends it back. Every action re-checks who is signed in, and the file is read on the server.
import { redirect } from "next/navigation";
import { MAX_SLIP_BYTES, PETTY_SHEET_MAX_ROWS, PETTY_SHEETS_PAGE } from "@/lib/constants";
import { person } from "@/lib/access";
import { requireUser } from "@/lib/session";
import { checkPhoto } from "@/lib/records/photo-files";
import { approvesPettySheets, changesPettySheet, checkPettyEntries, checkPettyFile, decidePettySheet, deletePettySheet, editPettySheet, preparesPettySheets, readPettyBills, readPettySheet, savePettySheet } from "@/lib/services/petty-sheets";
import { userMessage } from "@/lib/services/errors";
import type { PettyDraftLine, PettySheetCheck } from "@/lib/types";

const text = (value: FormDataEntryValue | null, max: number) => String(value ?? "").replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, max);

const refused = (problem: string): PettySheetCheck => ({ ok: false, problems: [problem], lines: [], total: 0 });

async function upload(email: string, formData: FormData) {
  if (!preparesPettySheets(email)) return { error: "You cannot upload petty cash sheets." } as const;
  const file = formData.get("file");
  if (!(file instanceof File)) return { error: "Choose a file." } as const;
  const replaces = text(formData.get("replaces"), 16);
  return { file, replaces, check: await checkPettyFile(file, email, replaces) } as const;
}

/** The preview: what the file says and what is wrong with it. Nothing is saved. */
export async function checkPettySheetAction(formData: FormData): Promise<PettySheetCheck> {
  // outside the try: a refusal is a redirect, which the catch below would turn into an error text
  const email = await requireUser({ module: "admin-desk" });
  try {
    const u = await upload(email, formData);
    if ("error" in u) return refused(u.error!);
    const { ok, problems, lines, total } = u.check;
    return { ok, problems, lines, total };
  } catch (e) {
    return refused(userMessage(e, "The file could not be checked. Try again in a minute."));
  }
}

export async function submitPettySheetAction(formData: FormData): Promise<{ id: string } | { error: string }> {
  const email = await requireUser({ module: "admin-desk" });
  try {
    const u = await upload(email, formData);
    if ("error" in u) return { error: u.error! };
    const { file, replaces, check } = u;
    if (!check.ok) return { error: check.problems[0] };
    const at = new Date().toISOString();
    const by_name = person(email)?.name || email;
    await savePettySheet(
      {
        id: check.id,
        file_name: text(file.name, 120),
        by: email,
        by_name,
        at,
        status: "waiting",
        lines: check.lines,
        total: check.total,
        ...(replaces ? { replaces } : {}),
        history: [{ at, by: email, by_name, action: "submitted" }],
      },
      check.bytes,
    );
    return { id: check.id };
  } catch (e) {
    if (e instanceof Error && e.message === "duplicate") return { error: "This exact file was already sent." };
    return { error: userMessage(e, "The sheet could not be saved. Try again in a minute.") };
  }
}

const isSheetId = (id: unknown): id is string => typeof id === "string" && /^[a-f0-9]{16}$/.test(id);
const PHOTO_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** What the browser sent, as plain entries: every box a string, every photo a well-formed id. */
function draftsOf(input: unknown): PettyDraftLine[] {
  if (!Array.isArray(input)) return [];
  return input.slice(0, PETTY_SHEET_MAX_ROWS + 1).map((row: unknown) => {
    const r = (row && typeof row === "object" ? row : {}) as Record<string, unknown>;
    const get = (k: string) => (typeof r[k] === "string" ? r[k].slice(0, 400) : "");
    return {
      date: get("date"),
      branch: get("branch"),
      category: get("category"),
      description: get("description"),
      voucher: get("voucher"),
      amount: get("amount"),
      requested_by: get("requested_by"),
      remarks: get("remarks"),
      photos: Array.isArray(r.photos) ? r.photos.filter((p): p is string => typeof p === "string" && PHOTO_ID.test(p)) : [],
    };
  });
}

const SAVE_ERRORS: Record<string, string> = {
  gone: "This sheet can no longer be changed: it was already decided or deleted. Reload the page.",
  changed: "This sheet changed after you opened it. Reload the page and make your changes again.",
  busy: "Someone else saved at the same moment. Reload the page and check the sheet.",
  same: "Nothing was changed, so nothing was saved.",
  duplicate: "These entries were already sent. Check the list.",
};

const saveError = (e: unknown) => SAVE_ERRORS[e instanceof Error ? e.message : ""] || userMessage(e, "The sheet could not be saved. Try again in a minute.");

/** Reads the bills on one picture into entries for the person to check. The picture is not saved. */
export async function readPettyPictureAction(formData: FormData): Promise<{ lines: PettyDraftLine[] } | { error: string }> {
  const email = await requireUser({ module: "admin-desk" });
  if (!preparesPettySheets(email)) return { error: "You cannot add petty cash entries." };
  const file = formData.get("photo");
  if (!(file instanceof File)) return { error: "Choose a picture." };
  try {
    const bytes = Buffer.from(await file.arrayBuffer());
    const refused = bytes.length > MAX_SLIP_BYTES ? "The picture is too large." : checkPhoto(file.type, bytes);
    if (refused) return { error: refused };
    return { lines: await readPettyBills(bytes) };
  } catch (e) {
    console.warn("[petty-sheets] picture not read:", e instanceof Error ? e.message : "unknown error");
    return { error: "The picture could not be read just now. Try again in a minute, or type the entry." };
  }
}

/** Sends typed entries as a new sheet. `id` is made by the page, so pressing Send twice cannot save it twice. */
export async function submitPettyEntriesAction(id: string, entries: PettyDraftLine[]): Promise<{ id: string } | { problems: string[] }> {
  const email = await requireUser({ module: "admin-desk" });
  if (!preparesPettySheets(email)) return { problems: ["You cannot send petty cash sheets."] };
  if (!isSheetId(id)) return { problems: ["Reload the page and try again."] };
  try {
    const check = await checkPettyEntries(draftsOf(entries), email, null);
    if (!check.ok) return { problems: check.problems };
    const at = new Date().toISOString();
    const by_name = person(email)?.name || email;
    const day = new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Karachi" });
    await savePettySheet(
      { id, file_name: `Entries of ${day}`, typed: true, by: email, by_name, at, status: "waiting", lines: check.lines, total: check.total, history: [{ at, by: email, by_name, action: "submitted" }] },
      null,
    );
    return { id };
  } catch (e) {
    return { problems: [saveError(e)] };
  }
}

export async function editPettySheetAction(id: string, seen: number, entries: PettyDraftLine[]): Promise<{ id: string } | { problems: string[] }> {
  const email = await requireUser({ module: "admin-desk" });
  try {
    const sheet = isSheetId(id) ? await readPettySheet(id) : null;
    if (!sheet || !changesPettySheet(email, sheet)) return { problems: [SAVE_ERRORS.gone] };
    const check = await checkPettyEntries(draftsOf(entries), email, sheet);
    if (!check.ok) return { problems: check.problems };
    await editPettySheet(id, check, seen, email);
    return { id };
  } catch (e) {
    return { problems: [saveError(e)] };
  }
}

export async function deletePettySheetAction(id: string): Promise<{ error?: string }> {
  const email = await requireUser({ module: "admin-desk" });
  if (!isSheetId(id)) return { error: "Reload the page and try again." };
  try {
    await deletePettySheet(id, email); // refuses anyone but the sender, and a decided sheet
    return {};
  } catch (e) {
    return { error: saveError(e) };
  }
}

export async function decidePettySheetAction(formData: FormData) {
  const email = await requireUser({ module: "admin-desk" });
  const id = text(formData.get("id"), 16);
  const page = `${PETTY_SHEETS_PAGE}/${/^[a-f0-9]{16}$/.test(id) ? id : ""}`;
  if (!approvesPettySheets(email)) redirect(`${page}?e=forbidden`);
  const decision = String(formData.get("decision"));
  if (decision !== "approved" && decision !== "rejected" && decision !== "returned") redirect(`${page}?e=forbidden`);
  const note = text(formData.get("note"), 300);
  if (decision !== "approved" && note.length < 3) redirect(`${page}?e=note`);
  let flag = `ok=${decision}`;
  try {
    await decidePettySheet(id, decision, email, note, Number(formData.get("seen")));
  } catch (e) {
    const code = e instanceof Error ? e.message : "";
    flag = code === "gone" || code === "busy" || code === "changed" ? `e=${code}` : "e=save";
    if (flag === "e=save") console.warn("[petty-sheets] decision failed:", code || "unknown error");
  }
  redirect(`${page}?${flag}`);
}
