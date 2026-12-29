"use server";

// The WhatsApp outbox page. Every button here is Ata's alone: opening the page is not enough, and the tech master role
// opens it too.
import { redirect } from "next/navigation";
import { requireWrite } from "@/lib/access";
import { WHATSAPP_TYPES } from "@/lib/constants";
import { isCeoApprover } from "@/lib/powers";
import { listQuestions } from "@/lib/records/questions";
import { getTask } from "@/lib/records/tasks";
import { userMessage } from "@/lib/services/errors";
import type { WaAbout, WaSettings } from "@/lib/types";
import { changeWhatsApp, whatsappSettings } from "@/lib/whatsapp/outbox";
import { whatsappProvider } from "@/lib/whatsapp/provider";
import { reviewReply } from "@/lib/whatsapp/replies";
import { parsePeople, parseQuiet, parseRecipients } from "@/lib/whatsapp/rules";

const PAGE = "/aisha/outbox";
const back = (code: string): never => redirect(`${PAGE}?m=${code}`);

async function ataOnly(): Promise<string> {
  const email = await requireWrite("aisha");
  if (!isCeoApprover(email)) back("ata");
  return email;
}

/** The kill switch and preview. Stopping never waits for anything else to be right; turning preview off does. */
export async function switchWhatsApp(formData: FormData) {
  const email = await ataOnly();
  const op = String(formData.get("op") ?? "");
  const changes: Record<string, Partial<WaSettings>> = { stop: { stopped: true }, start: { stopped: false }, preview_on: { preview: true }, preview_off: { preview: false } };
  const change = Object.hasOwn(changes, op) ? changes[op] : null;
  if (!change) return back("bad");
  if (op === "preview_off") {
    if (!whatsappProvider()) back("provider");
    if (!(await whatsappSettings())?.quiet) back("quiet");
  }
  try {
    await changeWhatsApp(email, change);
  } catch (e) {
    userMessage(e, "", 300, "whatsapp");
    back("save");
  }
  back(op);
}

/** Quiet hours, who gets each type, and people's numbers. All or nothing: one line that cannot be read saves nothing. */
export async function saveWhatsAppSettings(formData: FormData): Promise<{ error?: string }> {
  const email = await ataOnly();
  const f = (name: string) => String(formData.get(name) ?? "").trim();
  const quiet = parseQuiet(f("quiet_from"), f("quiet_to"));
  if (!quiet && (f("quiet_from") || f("quiet_to"))) return { error: "Fill in both quiet-hour times." };
  const recipients = {} as WaSettings["recipients"];
  for (const t of WHATSAPP_TYPES) {
    const { list, bad } = parseRecipients(t.to === "list" ? f(`to_${t.id}`) : "");
    if (bad) return { error: `${t.label}: this line could not be read: "${bad}". Write "Name, 0300 1234567" or "Group: name of the group".` };
    recipients[t.id] = list;
  }
  const { people, bad } = parsePeople(f("people"));
  if (bad) return { error: `People: this line could not be read: "${bad}". Write "email, 0300 1234567".` };
  try {
    await changeWhatsApp(email, { quiet, recipients, people });
    return {};
  } catch (e) {
    return { error: userMessage(e, "The settings could not be saved. Try again in a minute.", 300, "whatsapp") };
  }
}

/** Takes a reply off the review list: with a question or task number it is kept there, without one it is marked as seen. */
export async function placeReply(formData: FormData) {
  const email = await ataOnly();
  const id = String(formData.get("id") ?? "").slice(0, 300);
  const kind = String(formData.get("kind") ?? "");
  const number = String(formData.get("number") ?? "").trim().replace(/^q/i, "");
  let about: WaAbout | null = null;
  let code: string;
  try {
    if (kind === "question" || kind === "task") about = { kind, id: number };
    const known = !about || (/^[\w-]{1,40}$/.test(number) && (kind === "question" ? (await listQuestions()).some((q) => q.id === number) : !!(await getTask(number))));
    code = !known ? "number" : (await reviewReply(id, email, about)) ? "placed" : "gone";
  } catch (e) {
    userMessage(e, "", 300, "whatsapp");
    code = "save";
  }
  back(code);
}
