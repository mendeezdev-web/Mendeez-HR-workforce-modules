// Every change of who may open what: one line in the change history, and a push to Ata's phone.
import type { Person } from "@/lib/types";
import { person } from "@/lib/access";
import { recordConfigChange } from "@/lib/live/config-history";
import { notify } from "@/lib/cron/notify";

type Row = { role: string; shop: string; active: boolean; name: string };
const rowOf = (p: Person | null): Row | null => (p ? { role: p.role, shop: p.shop, active: p.active, name: p.name } : null);
const say = (r: Row | null) => (r ? `${r.role}${r.shop ? `, shop ${r.shop}` : ""}${r.active ? "" : ", off"}` : "no login");

/** Call after the change is saved, with the person as they were before. Never throws: the change itself already stands. */
export async function logAccessChange(email: string, by: string, screen: string, before: Person | null): Promise<void> {
  const was = rowOf(before);
  const now = rowOf(person(email));
  await recordConfigChange({ key: `app_users:${email}`, by, screen, before: was, after: now });
  await notify("Access changed", `${email}: ${say(was)} -> ${say(now)}. Changed by ${by}.`, { tags: "key" }).catch(() => false);
}

/** A login's sign-in details were set by someone else. Says that it happened, never the password. */
export async function logPasswordReset(email: string, by: string, screen: string): Promise<void> {
  await recordConfigChange({ key: `app_users:${email}`, by, screen, before: null, after: { password: "reset" } });
  await notify("Staff password reset", `${email}: password reset by ${by}.`, { tags: "key" }).catch(() => false);
}
