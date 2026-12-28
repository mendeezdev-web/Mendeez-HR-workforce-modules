// The rules of a notice. Pure, so they can be tested on their own.
import { NOTICE_BODY_MAX, NOTICE_TITLE_MAX } from "@/lib/constants";
import { isDay } from "@/lib/services/dates";
import type { NoticeFields } from "@/lib/types";

const realDay = (s: string) => {
  const d = new Date(s + "T00:00:00Z");
  return isDay(s) && !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};

/** A notice shows up to and including its end date. */
export const hasEnded = (n: Pick<NoticeFields, "ends_on">, today: string) => !!n.ends_on && n.ends_on < today;

export function checkNotice(
  input: { title: string; body: string; pinned: boolean; ends_on: string },
  today: string,
): { ok: true; value: NoticeFields } | { ok: false; error: string } {
  const title = input.title.replace(/\s+/g, " ").trim();
  if (!title) return { ok: false, error: "Enter a title." };
  if (title.length > NOTICE_TITLE_MAX) return { ok: false, error: `The title can be at most ${NOTICE_TITLE_MAX} characters.` };
  // a form sends line breaks as \r\n, which would count twice
  const body = input.body.replace(/\r\n?/g, "\n").replace(/\n\s*\n/g, "\n\n").trim();
  if (!body) return { ok: false, error: "Enter the message." };
  if (body.length > NOTICE_BODY_MAX) return { ok: false, error: `The message can be at most ${NOTICE_BODY_MAX} characters.` };
  const ends_on = input.ends_on.trim() || null;
  if (ends_on && !realDay(ends_on)) return { ok: false, error: "Enter a valid end date, or leave it empty." };
  if (hasEnded({ ends_on }, today)) return { ok: false, error: "The end date has already passed. Choose a later date, or leave it empty." };
  return { ok: true, value: { title, body, pinned: input.pinned, ends_on } };
}
