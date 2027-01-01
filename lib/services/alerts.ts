// The app's own alerts: a row in the bell for each person, and a pop-up on every phone or browser that person turned on.
// Pop-ups use web push: the browser maker's service carries the message, sealed so that only that device can read it.
// They need ALERTS_PUSH_KEY and supabase/migrations/0033_alerts.sql; without either, nothing here gets in the way.
// Server-only.
import { createECDH } from "node:crypto";
import webpush, { WebPushError } from "web-push";
import { ALERT_DEVICES_TABLE, ALERTS_SHOWN, ALERTS_TABLE, LOGIN_LOG_TABLE, POWERS, PUSH_HOSTS } from "@/lib/constants";
import type { AlertDevice, AlertRow, AlertsView, NotifyOptions } from "@/lib/types";
import { person } from "@/lib/access";
import { isSignInAllowed, refreshAccess } from "@/lib/access-store";
import { dbDelete, dbInsert, dbSelect, dbUpdate, dbUpsert, eq } from "@/lib/api/db";
import { isCeoApprover } from "@/lib/powers";

const why = (e: unknown) => (e instanceof Error ? e.message : "failed").slice(0, 200);
/** True when the migration has not been run yet. */
const missing = (e: unknown) => /\(404\)|PGRST20[25]|42P01/.test(why(e));
const inList = (values: string[]) => `in.(${values.map((v) => encodeURIComponent(`"${v}"`)).join(",")})`;
/** An alert may take this long before the save or the job that sent it goes on. */
const GIVE_UP_MS = 15_000;

/**
 * Who has the bell: every active login. The company's own alerts (feeds, jobs, approvals) still go to Ata alone; a
 * person's bell holds what was sent to them: a task they were given, a meeting they are in, their pay, an announcement.
 */
export const hasBell = (email: string) => isCeoApprover(email) || !!person(email)?.active;

/** True when app_alerts has no `kind` column yet (supabase/migrations/0034_workforce.sql not run). */
const noKind = (e: unknown) => /PGRST204|42703|'kind' column|column .*kind.* does not exist/.test(why(e));

/** The key pair from ALERTS_PUSH_KEY (the private half, base64url), or null when it is missing or not a key. */
export function pushKeys(raw = process.env.ALERTS_PUSH_KEY): { publicKey: string; privateKey: string } | null {
  const privateKey = (raw || "").trim();
  const bytes = Buffer.from(privateKey, "base64url");
  if (bytes.length !== 32) return null;
  try {
    const pair = createECDH("prime256v1");
    pair.setPrivateKey(bytes);
    return { publicKey: pair.getPublicKey().toString("base64url"), privateKey };
  } catch {
    return null;
  }
}

/** Only a page of this app: an alert never opens another site. */
export const pageOf = (url: string | undefined) => (url && /^\/([^/\\]|$)/.test(url) ? url : "/");

/** What the browser hands over when a person turns pop-ups on, or null when it is not a real push address. */
export function readDevice(raw: unknown): Pick<AlertDevice, "endpoint" | "p256dh" | "auth"> | null {
  const d = raw as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } | null;
  const { endpoint, keys } = d ?? {};
  if (typeof endpoint !== "string" || endpoint.length > 1000 || typeof keys?.p256dh !== "string" || typeof keys.auth !== "string") return null;
  if (Buffer.from(keys.p256dh, "base64url").length !== 65 || Buffer.from(keys.auth, "base64url").length !== 16) return null;
  try {
    const u = new URL(endpoint);
    if (u.protocol !== "https:" || u.port || u.username || u.password || !PUSH_HOSTS.test(u.hostname)) return null;
  } catch {
    return null;
  }
  return { endpoint, p256dh: keys.p256dh, auth: keys.auth };
}

/** The devices to send to. One whose sign-in was ended, here or from another device, is forgotten first. */
async function devicesOf(emails: string[]): Promise<AlertDevice[]> {
  const all = await dbSelect<AlertDevice>(ALERT_DEVICES_TABLE, `select=endpoint,email,p256dh,auth,sid&email=${inList(emails)}&limit=200`);
  const sids = [...new Set(all.map((d) => d.sid).filter(Boolean))];
  if (!sids.length) return all;
  const ended = new Set((await dbSelect<{ id: string }>(LOGIN_LOG_TABLE, `select=id&id=${inList(sids)}&signed_out_at=not.is.null&limit=200`)).map((s) => s.id));
  await Promise.all(all.filter((d) => ended.has(d.sid)).map((d) => removeDevice(d.email, d.endpoint).catch(() => {})));
  return all.filter((d) => !ended.has(d.sid));
}

async function pushTo(device: AlertDevice, message: string, high: boolean, keys: { publicKey: string; privateKey: string }): Promise<boolean> {
  try {
    await webpush.sendNotification({ endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } }, message, {
      vapidDetails: { subject: "https://dash.mendeez.com", ...keys },
      TTL: 86_400, // a phone that is off gets it when it comes back within a day
      urgency: high ? "high" : "normal",
      timeout: 10_000,
    });
    return true;
  } catch (e) {
    // the browser turned it off or the app was removed: the address is dead for good
    if (e instanceof WebPushError && (e.statusCode === 404 || e.statusCode === 410)) await removeDevice(device.email, device.endpoint).catch(() => {});
    // never the address itself: whoever has it can reach the phone
    else console.warn("[alerts] a pop-up was not sent:", e instanceof WebPushError ? `HTTP ${e.statusCode}` : why(e));
    return false;
  }
}

async function send(title: string, body: string, opts: NotifyOptions, to: readonly string[]): Promise<number> {
  await refreshAccess();
  const people = to.map((e) => e.toLowerCase()).filter(isSignInAllowed);
  if (!people.length) return 0;
  const url = pageOf(opts.url);
  const rows = people.map((email) => ({ email, title: title.slice(0, 200), body: body.slice(0, 4000), url }));
  const kind = opts.kind && opts.kind !== "system" ? opts.kind : "";
  const bell = opts.again
    ? null
    : (kind ? dbInsert(ALERTS_TABLE, rows.map((r) => ({ ...r, kind }))) : dbInsert(ALERTS_TABLE, rows))
        // before 0034 is run the alert is kept without its kind
        .catch((e) => (kind && noKind(e) ? dbInsert(ALERTS_TABLE, rows) : Promise.reject(e)))
        .catch((e) => {
          if (!missing(e)) console.warn("[alerts] not written to the bell:", why(e));
        });
  const keys = pushKeys();
  // a push message holds about 4,000 bytes; the bell has the whole text
  const message = JSON.stringify({ title: title.slice(0, 120), body: body.slice(0, 700), url });
  const sent = keys ? await Promise.all((await devicesOf(people)).map((d) => pushTo(d, message, opts.priority === "high", keys))) : [];
  await bell;
  return sent.filter(Boolean).length;
}

/** Puts the alert in the bell and on the phones. Gives the number of phones it reached. Never throws. */
export async function sendAlert(title: string, body: string, opts: NotifyOptions = {}, to: readonly string[] = POWERS.ceo_approver.emails): Promise<number> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("no answer in time")), GIVE_UP_MS);
    });
    return await Promise.race([send(title, body, opts, to), late]);
  } catch (e) {
    if (!missing(e)) console.warn("[alerts] not sent:", why(e));
    return 0;
  } finally {
    clearTimeout(timer);
  }
}

// ---- the bell ----

const UNREAD = "read_at=is.null";

export async function alertsOf(email: string, sid: string): Promise<AlertsView> {
  const me = eq(email.toLowerCase());
  const key = pushKeys()?.publicKey ?? "";
  try {
    const [alerts, unread, devices] = await Promise.all([
      dbSelect<AlertRow>(ALERTS_TABLE, `select=id,title,body,url,at,read_at&email=${me}&order=id.desc&limit=${ALERTS_SHOWN}`),
      dbSelect<{ id: number }>(ALERTS_TABLE, `select=id&email=${me}&${UNREAD}&limit=100`),
      dbSelect<{ endpoint: string }>(ALERT_DEVICES_TABLE, `select=endpoint&email=${me}&sid=${eq(sid)}&limit=50`),
    ]);
    return { ready: true, alerts, unread: unread.length, key, devices: devices.map((d) => d.endpoint) };
  } catch (e) {
    if (missing(e)) return { ready: false, alerts: [], unread: 0, key: "", devices: [] };
    throw e;
  }
}

/** One page of a person's own alerts for Notifications, newest first, with one more row than `size` when there is a next page. */
export async function alertsPage(email: string, opts: { kind?: string; unread?: boolean; offset: number; size: number }): Promise<{ ready: boolean; kinds: boolean; rows: AlertRow[]; unread: number }> {
  const me = eq(email.toLowerCase());
  const filter = `email=${me}${opts.unread ? `&${UNREAD}` : ""}&order=id.desc&limit=${opts.size + 1}&offset=${opts.offset}`;
  const unread = () => dbSelect<{ id: number }>(ALERTS_TABLE, `select=id&email=${me}&${UNREAD}&limit=500`);
  try {
    try {
      const [rows, open] = await Promise.all([
        dbSelect<AlertRow>(ALERTS_TABLE, `select=id,title,body,url,at,read_at,kind&${filter}${opts.kind ? `&kind=${eq(opts.kind)}` : ""}`),
        unread(),
      ]);
      return { ready: true, kinds: true, rows, unread: open.length };
    } catch (e) {
      if (!noKind(e)) throw e;
    }
    // before 0034 is run there are no kinds: everything is listed, whatever kind was asked for
    const [rows, open] = await Promise.all([dbSelect<AlertRow>(ALERTS_TABLE, `select=id,title,body,url,at,read_at&${filter}`), unread()]);
    return { ready: true, kinds: false, rows, unread: open.length };
  } catch (e) {
    if (missing(e)) return { ready: false, kinds: false, rows: [], unread: 0 };
    throw e;
  }
}

/** Marks everything up to `lastId` as read, so an alert that came in a moment ago stays new. */
export async function markRead(email: string, lastId: number): Promise<void> {
  await dbUpdate(ALERTS_TABLE, `email=${eq(email.toLowerCase())}&id=lte.${lastId}&${UNREAD}`, { read_at: new Date().toISOString() });
}

export async function saveDevice(email: string, sid: string, raw: unknown, label: string): Promise<boolean> {
  const device = readDevice(raw);
  if (!device) return false;
  await dbUpsert(ALERT_DEVICES_TABLE, [{ ...device, email: email.toLowerCase(), sid, label: label.slice(0, 200), at: new Date().toISOString() }], "endpoint");
  return true;
}

export async function removeDevice(email: string, endpoint: string): Promise<void> {
  await dbDelete(ALERT_DEVICES_TABLE, `email=${eq(email.toLowerCase())}&endpoint=${eq(endpoint)}`);
}
