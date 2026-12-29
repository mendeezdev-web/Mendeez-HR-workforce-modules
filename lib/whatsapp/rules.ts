// The rules of the WhatsApp outbox: what the settings say, when sending is open, and how a recipient is typed. Pure.
// Everything missing or unreadable counts as "do not send".
import { WHATSAPP_TYPES } from "@/lib/constants";
import type { WaGate, WaRecipient, WaSettings, WaTypeId } from "@/lib/types";

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** A number as digits with the country code ("0300 1234567" becomes 923001234567), or "" when it is not one. */
export function phoneDigits(raw: string): string {
  if (/[^\d\s()+.-]/.test(raw)) return "";
  const digits = raw.replace(/\D/g, "").replace(/^00/, "").replace(/^0(?=3\d{9}$)/, "92");
  return /^[1-9]\d{9,14}$/.test(digits) ? digits : "";
}

function recipient(v: unknown): WaRecipient | null {
  const r = (v ?? {}) as Partial<WaRecipient>;
  const group = r.group === true;
  const to = group ? text(r.to, 100) : phoneDigits(text(r.to, 40));
  return to ? { name: text(r.name, 80) || to, to, group } : null;
}

/** The saved settings, or the safe ones: no document means preview, and a flag that is not plainly false counts as on. */
export function readSettings(doc: unknown): WaSettings {
  const d = (doc && typeof doc === "object" ? doc : null) as Record<string, unknown> | null;
  const quiet = d?.quiet as { from?: unknown; to?: unknown } | null | undefined;
  const lists = (d?.recipients ?? {}) as Record<string, unknown>;
  const people = (d?.people ?? {}) as Record<string, unknown>;
  return {
    stopped: d ? d.stopped !== false : false,
    preview: d?.preview !== false,
    live_since: typeof d?.live_since === "string" && !Number.isNaN(Date.parse(d.live_since)) ? d.live_since : null,
    quiet: quiet && TIME.test(String(quiet.from)) && TIME.test(String(quiet.to)) ? { from: String(quiet.from), to: String(quiet.to) } : null,
    recipients: Object.fromEntries(WHATSAPP_TYPES.map((t) => [t.id, (Array.isArray(lists[t.id]) ? (lists[t.id] as unknown[]) : []).map(recipient).filter((r): r is WaRecipient => !!r)])) as WaSettings["recipients"],
    people: Object.fromEntries(Object.entries(people).map(([email, to]) => [email.trim().toLowerCase(), phoneDigits(String(to))]).filter(([, to]) => to)),
  };
}

/** True inside the quiet hours, Pakistan time. They may pass midnight (22:00 to 08:00). The same time twice means none. */
export function isQuiet(quiet: { from: string; to: string }, at: Date): boolean {
  const now = new Date(at.getTime() + 5 * 3600_000).toISOString().slice(11, 16);
  return quiet.from <= quiet.to ? now >= quiet.from && now < quiet.to : now >= quiet.from || now < quiet.to;
}

/** Whether a message may go out at this moment, or why not. `settings` is null when they could not be read. */
export function gateOf(settings: WaSettings | null, hasProvider: boolean, at: Date): WaGate {
  if (!settings) return "unreadable";
  if (settings.stopped) return "stopped";
  if (!hasProvider) return "no_provider";
  if (settings.preview || !settings.live_since) return "preview";
  if (!settings.quiet) return "no_quiet_hours";
  return isQuiet(settings.quiet, at) ? "quiet" : "open";
}

/** Who gets a message of this type. A question or a chase goes to the person it is about; every other type to its list. */
export function recipientsOf(settings: WaSettings | null, type: WaTypeId, person?: { email: string; name: string }): WaRecipient[] {
  if (!settings) return [];
  if (WHATSAPP_TYPES.find((t) => t.id === type)?.to !== "person") return settings.recipients[type];
  const to = person ? settings.people[person.email.trim().toLowerCase()] : "";
  return to ? [{ name: person!.name || person!.email, to, group: false }] : [];
}

/** One recipient a line: "Name, 0300 1234567", or "Group: name of the group". `bad` is the first line that is neither. */
export function parseRecipients(typed: string): { list: WaRecipient[]; bad: string } {
  const list: WaRecipient[] = [];
  for (const line of typed.split("\n").map((l) => l.trim()).filter(Boolean)) {
    const group = /^group\s*:\s*(.+)$/i.exec(line);
    const at = line.lastIndexOf(",");
    const one = group ? recipient({ name: group[1], to: group[1], group: true }) : at > 0 ? recipient({ name: line.slice(0, at), to: line.slice(at + 1) }) : null;
    if (!one) return { list: [], bad: line.slice(0, 60) };
    if (!list.some((r) => r.to === one.to)) list.push(one);
  }
  return { list, bad: "" };
}

/** One person a line: "email, 0300 1234567". */
export function parsePeople(typed: string): { people: Record<string, string>; bad: string } {
  const people: Record<string, string> = {};
  for (const line of typed.split("\n").map((l) => l.trim()).filter(Boolean)) {
    const [email, number = ""] = line.split(",").map((p) => p.trim());
    const to = phoneDigits(number);
    if (!/^[^\s@]+@[^\s@]+$/.test(email) || !to) return { people: {}, bad: line.slice(0, 60) };
    people[email.toLowerCase()] = to;
  }
  return { people, bad: "" };
}

export const recipientLines = (list: WaRecipient[]) => list.map((r) => (r.group ? `Group: ${r.to}` : `${r.name}, ${r.to}`)).join("\n");
export const peopleLines = (people: Record<string, string>) => Object.entries(people).map(([email, to]) => `${email}, ${to}`).join("\n");

/** Both opening and closing times, or null when one is missing or is not a time. */
export function parseQuiet(from: string, to: string): WaSettings["quiet"] {
  return TIME.test(from) && TIME.test(to) ? { from, to } : null;
}
