// Every change of who may open what: one line in the change history, a push to Ata's phone, and a WhatsApp message in
// the outbox. The push stays while the outbox only previews, so Ata is always told.
import type { Person } from "@/lib/types";
import { person } from "@/lib/access";
import { recordConfigChange } from "@/lib/live/config-history";
import { notify } from "@/lib/cron/notify";
import { queueWhatsApp } from "@/lib/whatsapp/outbox";

type Row = { role: string; shop: string; active: boolean; name: string };
const rowOf = (p: Person | null): Row | null => (p ? { role: p.role, shop: p.shop, active: p.active, name: p.name } : null);
const say = (r: Row | null) => (r ? `${r.role}${r.shop ? `, shop ${r.shop}` : ""}${r.active ? "" : ", off"}` : "no login");

/** Each call is one event, so its key carries the moment. */
async function tell(title: string, email: string, body: string, by: string): Promise<void> {
  await notify(title, body, { tags: "key", url: "/access" }).catch(() => false);
  await queueWhatsApp({ type: "access_change", key: `${email}:${new Date().toISOString()}`, body: `${title}\n${body}`, by });
}

/** Call after the change is saved, with the person as they were before. Never throws: the change itself already stands. */
export async function logAccessChange(email: string, by: string, screen: string, before: Person | null): Promise<void> {
  const was = rowOf(before);
  const now = rowOf(person(email));
  await recordConfigChange({ key: `app_users:${email}`, by, screen, before: was, after: now });
  await tell("Access changed", email, `${email}: ${say(was)} -> ${say(now)}. Changed by ${by}.`, by);
}

/** A login's sign-in details were set by someone else. Says that it happened, never the password. */
export async function logPasswordReset(email: string, by: string, screen: string): Promise<void> {
  await recordConfigChange({ key: `app_users:${email}`, by, screen, before: null, after: { password: "reset" } });
  await tell("Staff password reset", email, `${email}: password reset by ${by}.`, by);
}
