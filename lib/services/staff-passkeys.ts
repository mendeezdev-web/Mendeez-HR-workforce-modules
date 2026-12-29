// Phone fingerprint / Face ID keys (WebAuthn passkeys) used to check in and out. Server-only.
//
// A key is added on My profile > Attendance from the person's own phone, and proves on every check-in that the
// phone's owner unlocked it with their finger or face (userVerification "required"). The phone keeps the private
// key; only the public key is stored here, in one app_config document (STAFF_PASSKEYS_KEY) keyed by email.
//
// One phone per person: a key checks in only after HR (or the systems coordinator) approved it, and approving one turns
// the person's others off. That is about checking in and nothing else. The same keys are the second step when the highest
// logins sign in (lib/actions/login.ts), so signing in takes every key, whatever its check-in state, and a key is never
// deleted by an approval. passkeysOf counts them all for the same reason.
//
// The challenge for each ceremony travels in a short-lived signed cookie (signShort), so it works on any server
// instance. A key belongs to the web address it was added on: if the app's address changes, keys are added again.
import { DEVICE_COOKIE, DEVICE_COOKIE_S, PASSKEY_CHALLENGE_MS, PASSKEY_COOKIE, PASSKEYS_MAX, STAFF_PASSKEYS_KEY } from "@/lib/constants";
import type { StaffPasskey } from "@/lib/types";
import { randomUUID } from "node:crypto";
import { cookies, headers } from "next/headers";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type AuthenticatorTransportFuture,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import { readAppConfig, readAppConfigRow, writeAppConfigIf } from "@/lib/live/app-config";
import { person } from "@/lib/access";
import { openShort, signShort } from "@/lib/services/auth";
import { isPrivileged } from "@/lib/sign-in-rules";

type Doc = Record<string, StaffPasskey[]>;

/** The site the phone talks to: rpID is the host name, origin the full address the page was opened on. */
async function site(): Promise<{ rpID: string; origin: string }> {
  const h = await headers();
  const host = (h.get("x-forwarded-host") || h.get("host") || "localhost").split(",")[0].trim();
  const rpID = host.replace(/:\d+$/, "");
  const local = rpID === "localhost" || rpID === "127.0.0.1";
  const proto = (h.get("x-forwarded-proto") || (local ? "http" : "https")).split(",")[0].trim();
  return { rpID, origin: `${proto}://${host}` };
}

export async function passkeysOf(email: string): Promise<StaffPasskey[]> {
  return ((await readAppConfig<Doc>(STAFF_PASSKEYS_KEY)) || {})[email.toLowerCase()] || [];
}

/** Every login's keys, read now (HR > Phones, and the check for one phone used by two people). */
export async function allPasskeys(): Promise<Doc> {
  return (await readAppConfig<Doc>(STAFF_PASSKEYS_KEY, { fresh: true })) || {};
}

/** Whether this login's keys are also its second step at sign-in. (The owner's login has the role "owner".) */
export const signsInWithKeys = (email: string) => isPrivileged(person(email)?.role || "");

export type PhoneState = "none" | "waiting" | "pick" | "ok";

/** The one key that checks a person in, or what is missing. Two approved keys can only come from a bad edit: then none counts. */
export function checkInPhone(keys: StaffPasskey[]): { state: PhoneState; key: StaffPasskey | null } {
  const ok = keys.filter((k) => k.checkin === "ok");
  if (ok.length === 1) return { state: "ok", key: ok[0] };
  const waiting = keys.filter((k) => k.checkin !== "off");
  return { state: !waiting.length ? "none" : waiting.length === 1 ? "waiting" : "pick", key: null };
}

/** This browser's random id, made on first use. It only links check-ins from one phone, so it is not a secret. */
export async function deviceId(): Promise<string> {
  const jar = await cookies();
  const had = jar.get(DEVICE_COOKIE)?.value || "";
  const id = /^[0-9a-f-]{36}$/.test(had) ? had : randomUUID();
  jar.set(DEVICE_COOKIE, id, { httpOnly: true, sameSite: "lax", path: "/", maxAge: DEVICE_COOKIE_S, secure: process.env.NODE_ENV === "production" });
  return id;
}

/**
 * HR's answer about one key. Yes: it becomes the person's one check-in phone and the others stop checking in. No: it does
 * not check in (also how a lost phone is stopped). Every key stays on the list, so signing in is untouched.
 */
export async function decidePhone(email: string, id: string, approve: boolean, by: string): Promise<void> {
  const addr = email.toLowerCase();
  await change(by, (doc) => {
    if (!doc[addr]?.some((k) => k.id === id)) throw new Error("gone");
    const at = new Date().toISOString();
    doc[addr] = doc[addr].map((k): StaffPasskey => {
      if (k.id === id) return { ...k, checkin: approve ? "ok" : "off", decided_by: by, decided_at: at };
      return approve && k.checkin !== "off" ? { ...k, checkin: "off", decided_by: by, decided_at: at } : k;
    });
  });
}

/**
 * The keys left when one more is added, or null when there is no room. The oldest phone that no longer checks in makes
 * room, except on a login that signs in with its keys: there the person removes one themselves.
 */
function makeRoom(email: string, keys: StaffPasskey[]): StaffPasskey[] | null {
  if (keys.length < PASSKEYS_MAX) return keys;
  const old = signsInWithKeys(email) ? undefined : keys.find((k) => k.checkin === "off");
  return old ? keys.filter((k) => k !== old) : null;
}

/** Everyone's key count, for the Users > Staff logins list. */
export async function passkeyCounts(): Promise<Record<string, number>> {
  const doc = (await readAppConfig<Doc>(STAFF_PASSKEYS_KEY)) || {};
  return Object.fromEntries(Object.entries(doc).map(([e, keys]) => [e, keys.length]));
}

async function change(by: string, edit: (doc: Doc) => void): Promise<void> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const row = await readAppConfigRow<Doc>(STAFF_PASSKEYS_KEY);
    const doc: Doc = { ...(row?.value || {}) };
    edit(doc);
    if (await writeAppConfigIf(STAFF_PASSKEYS_KEY, doc, by, row?.updated_at ?? null)) return;
  }
  throw new Error("busy");
}

async function setChallenge(email: string, purpose: string, challenge: string) {
  const jar = await cookies();
  jar.set(`${PASSKEY_COOKIE}_${purpose}`, signShort(email, purpose, challenge, PASSKEY_CHALLENGE_MS), {
    httpOnly: true,
    sameSite: "strict",
    path: "/",
    maxAge: PASSKEY_CHALLENGE_MS / 1000,
    secure: process.env.NODE_ENV === "production",
  });
}

async function takeChallenge(email: string, purpose: string): Promise<string | null> {
  const jar = await cookies();
  const name = `${PASSKEY_COOKIE}_${purpose}`;
  const value = openShort(jar.get(name)?.value, email, purpose);
  jar.delete(name);
  return value;
}

const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64url");

/** Step 1 of adding a key on this phone. */
export async function registrationOptions(email: string, name: string): Promise<PublicKeyCredentialCreationOptionsJSON> {
  const { rpID } = await site();
  const keys = await passkeysOf(email);
  if (!makeRoom(email, keys)) throw new Error("too-many-keys");
  const options = await generateRegistrationOptions({
    rpName: "Mendeez",
    rpID,
    userName: email,
    userDisplayName: name || email,
    userID: new TextEncoder().encode(email.toLowerCase()),
    attestationType: "none",
    // a phone that was turned off may be added again; it then waits for approval like any other
    excludeCredentials: keys.filter((k) => k.checkin !== "off").map((k) => ({ id: k.id, transports: k.transports as AuthenticatorTransportFuture[] | undefined })),
    // The phone's own lock (fingerprint, face or phone PIN), not a USB key or another phone.
    authenticatorSelection: { authenticatorAttachment: "platform", userVerification: "required", residentKey: "preferred" },
  });
  await setChallenge(email, "add", options.challenge);
  return options;
}

/** Step 2 of adding a key: checks the phone's answer and keeps the public key. */
export async function saveRegistration(email: string, response: RegistrationResponseJSON, device: string): Promise<void> {
  const challenge = await takeChallenge(email, "add");
  if (!challenge) throw new Error("expired");
  const { rpID, origin } = await site();
  const result = await verifyRegistrationResponse({
    response,
    expectedChallenge: challenge,
    expectedOrigin: origin,
    expectedRPID: rpID,
    requireUserVerification: true,
  });
  if (!result.verified || !result.registrationInfo) throw new Error("not-verified");
  const c = result.registrationInfo.credential;
  const key: StaffPasskey = {
    id: c.id,
    publicKey: b64(c.publicKey),
    counter: c.counter,
    transports: c.transports,
    device: device.slice(0, 80) || "Phone",
    added_at: new Date().toISOString(),
    checkin: "waiting",
    device_id: await deviceId(),
  };
  const addr = email.toLowerCase();
  await change(email, (doc) => {
    const keys = (doc[addr] || []).filter((k) => k.id !== key.id);
    const room = makeRoom(email, keys);
    if (!room) throw new Error("too-many-keys");
    doc[addr] = [...room, key];
  });
}

/** The keys that count for this purpose: the one approved phone for a check-in, every key for signing in. Throws "no-keys", "waiting" or "pick". */
async function keysFor(email: string, purpose: string): Promise<StaffPasskey[]> {
  // read now for a check-in: a phone HR turned off a moment ago must not count for another minute
  const keys = purpose === "check" ? (await allPasskeys())[email.toLowerCase()] || [] : await passkeysOf(email);
  if (!keys.length) throw new Error("no-keys");
  if (purpose !== "check") return keys;
  const { state, key } = checkInPhone(keys);
  if (!key) throw new Error(state === "none" ? "no-keys" : state);
  return [key];
}

/** Step 1 of a check-in (or of signing in, with its own purpose): asks the phone to unlock a key that counts. Throws like keysFor. */
export async function authenticationOptions(email: string, purpose = "check"): Promise<PublicKeyCredentialRequestOptionsJSON> {
  const keys = await keysFor(email, purpose);
  const { rpID } = await site();
  const options = await generateAuthenticationOptions({
    rpID,
    userVerification: "required",
    allowCredentials: keys.map((k) => ({ id: k.id, transports: k.transports as AuthenticatorTransportFuture[] | undefined })),
  });
  await setChallenge(email, purpose, options.challenge);
  return options;
}

/** Step 2: true when a key that counts signed the challenge with the person's finger or face. */
export async function verifyAuthentication(email: string, response: AuthenticationResponseJSON, purpose = "check"): Promise<boolean> {
  const challenge = await takeChallenge(email, purpose);
  if (!challenge) throw new Error("expired");
  const keys = await keysFor(email, purpose);
  const key = keys.find((k) => k.id === response.id);
  if (!key) return false;
  const { rpID, origin } = await site();
  const result = await verifyAuthenticationResponse({
    response,
    expectedChallenge: challenge,
    expectedOrigin: origin,
    expectedRPID: rpID,
    requireUserVerification: true,
    credential: {
      id: key.id,
      publicKey: new Uint8Array(Buffer.from(key.publicKey, "base64url")),
      counter: key.counter,
      transports: key.transports as AuthenticatorTransportFuture[] | undefined,
    },
  });
  if (!result.verified) return false;
  const addr = email.toLowerCase();
  // The counter guards against a copied key. Saving it is best effort: a busy document does not fail the check-in.
  try {
    await change(email, (doc) => {
      doc[addr] = (doc[addr] || []).map((k) =>
        k.id === key.id ? { ...k, counter: result.authenticationInfo.newCounter, used_at: new Date().toISOString() } : k,
      );
    });
  } catch {
    // keep going
  }
  return true;
}

/** Removes one key (`id`), or every key of the person when `id` is empty. */
export async function removePasskeys(email: string, id: string, by: string): Promise<void> {
  const addr = email.toLowerCase();
  await change(by, (doc) => {
    const keys = (doc[addr] || []).filter((k) => id && k.id !== id);
    if (keys.length) doc[addr] = keys;
    else delete doc[addr];
  });
}
