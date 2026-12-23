"use server";

// Petty cash sheet actions (Admin > Petty Cash). Head office checks and sends an Excel sheet; only Ata Sb (APPROVERS)
// approves it, rejects it or sends it back. Every action re-checks who is signed in, and the file is read on the server.
import { redirect } from "next/navigation";
import { PETTY_SHEETS_PAGE } from "@/lib/constants";
import { person } from "@/lib/access";
import { requireUser } from "@/lib/session";
import { approvesPettySheets, checkPettyFile, decidePettySheet, preparesPettySheets, savePettySheet } from "@/lib/services/petty-sheets";
import { userMessage } from "@/lib/services/errors";
import type { PettySheetCheck } from "@/lib/types";

const text = (value: FormDataEntryValue | null, max: number) => String(value ?? "").replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, max);

const refused = (problem: string): PettySheetCheck => ({ ok: false, problems: [problem], lines: [], total: 0 });

async function upload(formData: FormData) {
  const email = await requireUser({ module: "admin-desk" });
  if (!preparesPettySheets(email)) return { email, error: "You cannot upload petty cash sheets." } as const;
  const file = formData.get("file");
  if (!(file instanceof File)) return { email, error: "Choose a file." } as const;
  const replaces = text(formData.get("replaces"), 16);
  return { email, file, replaces, check: await checkPettyFile(file, email, replaces) } as const;
}

/** The preview: what the file says and what is wrong with it. Nothing is saved. */
export async function checkPettySheetAction(formData: FormData): Promise<PettySheetCheck> {
  try {
    const u = await upload(formData);
    if ("error" in u) return refused(u.error!);
    const { ok, problems, lines, total } = u.check;
    return { ok, problems, lines, total };
  } catch (e) {
    return refused(userMessage(e, "The file could not be checked. Try again in a minute."));
  }
}

export async function submitPettySheetAction(formData: FormData): Promise<{ id: string } | { error: string }> {
  try {
    const u = await upload(formData);
    if ("error" in u) return { error: u.error! };
    const { email, file, replaces, check } = u;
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
    await decidePettySheet(id, decision, email, note);
  } catch (e) {
    const code = e instanceof Error ? e.message : "";
    flag = code === "gone" || code === "busy" ? `e=${code}` : "e=save";
    if (flag === "e=save") console.warn("[petty-sheets] decision failed:", code || "unknown error");
  }
  redirect(`${page}?${flag}`);
}
