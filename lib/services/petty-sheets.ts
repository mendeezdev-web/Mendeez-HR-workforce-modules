// Petty cash sheets (Admin > Petty Cash): who may do what, reading the file, and the saved sheets. One app_config
// document per sheet and one for its file; nothing is ever deleted. Server-only.
import { createHash } from "node:crypto";
import { APP_CONFIG_TABLE, APPROVERS, PETTY_SHEET_FILE_KEY, PETTY_SHEET_MAX_BYTES, PETTY_SHEET_SEE_ALL_ROLES, PETTY_SHEETS_KEY, READ_ONLY_ROLES } from "@/lib/constants";
import { canOpen, person, shopLock } from "@/lib/access";
import { supabaseConfigured } from "@/lib/api/supabase";
import { readSheet, readXlsx, SheetError } from "@/lib/finance/sheet-file";
import { readXls } from "@/lib/finance/xls-file";
import { readAppConfig, readAppConfigRow, supabaseBase, supabaseRequest, supabaseServiceAuth, writeAppConfig, writeAppConfigIf } from "@/lib/live/app-config";
import { checkPettyRows, duplicateProblems } from "@/lib/petty-sheet";
import { pktToday } from "@/lib/services/dates";
import type { PettySheet, PettySheetCheck } from "@/lib/types";

export const approvesPettySheets = (email: string) => APPROVERS.has(String(email || "").trim().toLowerCase());

/** Head office people with the Admin screen (not shop logins), and the approvers. */
export const opensPettySheets = (email: string) => approvesPettySheets(email) || (canOpen(email, "admin-desk") && !shopLock(email));

export const preparesPettySheets = (email: string) => opensPettySheets(email) && !READ_ONLY_ROLES.has(person(email)?.role || "");

export const seesPettySheet = (email: string, sheet: Pick<PettySheet, "by">) =>
  approvesPettySheets(email) || PETTY_SHEET_SEE_ALL_ROLES.has(person(email)?.role || "") || sheet.by.toLowerCase() === email.toLowerCase();

/** Every saved sheet, newest first. Throws when they cannot be read, so nothing is shown as empty that is not. */
export async function listPettySheets(): Promise<PettySheet[]> {
  if (!supabaseConfigured()) throw new Error("Supabase is not configured");
  const out: PettySheet[] = [];
  const page = 500;
  for (let offset = 0; ; offset += page) {
    const res = await supabaseRequest(
      `${supabaseBase()}/rest/v1/${APP_CONFIG_TABLE}?select=value&key=like.${encodeURIComponent(PETTY_SHEETS_KEY)}*&order=key.asc&limit=${page}&offset=${offset}`,
      () => ({ headers: supabaseServiceAuth() }),
    );
    if (!res.ok) throw new Error(`petty sheets read failed (${res.status})`);
    const rows = (await res.json()) as { value: PettySheet }[];
    out.push(...rows.map((r) => r.value));
    if (rows.length < page) break;
  }
  return out.sort((a, b) => b.at.localeCompare(a.at));
}

export async function readPettySheet(id: string): Promise<PettySheet | null> {
  if (!/^[a-f0-9]{16}$/.test(id)) return null;
  return (await readAppConfigRow<PettySheet>(PETTY_SHEETS_KEY + id))?.value ?? null;
}

export async function readPettySheetFile(id: string): Promise<Buffer | null> {
  const doc = await readAppConfig<{ data: string }>(PETTY_SHEET_FILE_KEY + id, { fresh: true });
  return doc ? Buffer.from(doc.data, "base64") : null;
}

async function rowsOf(bytes: Uint8Array, name: string): Promise<string[][]> {
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) return readXlsx(bytes, true);
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) return readXls(bytes);
  return readSheet(bytes, name); // the ".xls" that is really an HTML table
}

/**
 * Reads and checks one upload, against the sheets already saved too. `replaces` is the sent-back sheet this file
 * corrects. The preview and the submit both come through here, so what is saved is what was checked.
 */
export async function checkPettyFile(file: File, email: string, replaces: string): Promise<PettySheetCheck & { id: string; bytes: Uint8Array }> {
  const none = (problem: string) => ({ ok: false, problems: [problem], lines: [], total: 0, id: "", bytes: new Uint8Array() });
  if (!/\.xlsx?$/i.test(file.name)) return none("Choose an Excel file (.xlsx or .xls).");
  if (!file.size) return none("The file is empty.");
  if (file.size > PETTY_SHEET_MAX_BYTES) return none(`The file is larger than ${PETTY_SHEET_MAX_BYTES / 1000} KB. Remove pictures or extra sheets, or split it.`);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const id = createHash("sha256").update(bytes).digest("hex").slice(0, 16);

  const sheets = await listPettySheets();
  const same = sheets.find((s) => s.id === id);
  if (same) return none(`This exact file was already sent by ${same.by_name} (${same.status}). Change it before sending it again.`);
  if (replaces && !sheets.some((s) => s.id === replaces && s.status === "returned" && s.by.toLowerCase() === email.toLowerCase())) {
    return none("The sheet you are correcting is not one that was sent back to you.");
  }

  let rows: string[][];
  try {
    rows = await rowsOf(bytes, file.name);
  } catch (e) {
    return none(e instanceof SheetError ? e.message : "The file could not be read. Save it again as .xlsx and upload that.");
  }
  const check = checkPettyRows(rows, pktToday());
  const problems = [...check.problems, ...duplicateProblems(check.lines, sheets)];
  return { ...check, problems, ok: !problems.length, id, bytes };
}

async function change(id: string, by: string, edit: (sheet: PettySheet) => PettySheet): Promise<void> {
  const row = await readAppConfigRow<PettySheet>(PETTY_SHEETS_KEY + id);
  if (!row) throw new Error("gone");
  if (!(await writeAppConfigIf(PETTY_SHEETS_KEY + id, edit(row.value), by, row.updated_at))) throw new Error("busy");
}

/** Saves a checked file as a sheet waiting for approval. Throws "duplicate" when the same file got there first. */
export async function savePettySheet(sheet: PettySheet, bytes: Uint8Array): Promise<void> {
  // the file first: a sheet is never listed without the file behind it
  await writeAppConfig(PETTY_SHEET_FILE_KEY + sheet.id, { data: Buffer.from(bytes).toString("base64") }, sheet.by);
  if (!(await writeAppConfigIf(PETTY_SHEETS_KEY + sheet.id, sheet, sheet.by, null))) throw new Error("duplicate");
  if (sheet.replaces) {
    await change(sheet.replaces, sheet.by, (old) => ({
      ...old,
      status: "replaced",
      history: [...old.history, { at: sheet.at, by: sheet.by, by_name: sheet.by_name, action: "replaced", note: `Corrected file: ${sheet.file_name}` }],
    })).catch((e) => console.warn("[petty-sheets] could not mark the old sheet replaced:", e instanceof Error ? e.message : e));
  }
}

/** Approve, reject or send back a waiting sheet. Throws "gone" when it is not waiting any more. */
export async function decidePettySheet(id: string, status: "approved" | "rejected" | "returned", by: string, note: string): Promise<void> {
  await change(id, by, (s) => {
    if (s.status !== "waiting") throw new Error("gone");
    const at = new Date().toISOString();
    const by_name = person(by)?.name || by;
    return { ...s, status, decided_by: by, decided_by_name: by_name, decided_at: at, note, history: [...s.history, { at, by, by_name, action: status, ...(note ? { note } : {}) }] };
  });
}
