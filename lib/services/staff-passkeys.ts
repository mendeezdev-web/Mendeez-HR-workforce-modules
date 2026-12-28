// Phone fingerprint / Face ID keys (WebAuthn passkeys) used to check in and out. Server-only.
//
// A key is added on My profile > Attendance from the person's own phone, and proves on every check-in that the
// phone's owner unlocked it with their finger or face (userVerification "required"). The phone keeps the private
// key; only the public key is stored here, in one app_config document (STAFF_PASSKEYS_KEY) keyed by email.
//
// The challenge for each ceremony travels in a short-lived signed cookie (signShort), so it works on any server
// instance. A key belongs to the web address it was added on: if the app's address changes, keys are added again.
import { PASSKEY_CHALLENGE_MS, PASSKEY_COOKIE, PASSKEYS_MAX, STAFF_PASSKEYS_KEY } from "@/lib/constants";
import type { StaffPasskey } from "@/lib/types";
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
import { openShort, signShort } from "@/lib/services/auth";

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

/** A person's keys. `strict` reads them now and throws when they cannot be read (sign-in); otherwise that is an empty list. */
export async function passkeysOf(email: string, strict = false): Promise<StaffPasskey[]> {
  return ((await readAppConfig<Doc>(STAFF_PASSKEYS_KEY, { fresh: strict })) || {})[email.toLowerCase()] || [];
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
  if (keys.length >= PASSKEYS_MAX) throw new Error("too-many-keys");
  const options = await generateRegistrationOptions({
    rpName: "Mendeez",
    rpID,
    userName: email,
    userDisplayName: name || email,
    userID: new TextEncoder().encode(email.toLowerCase()),
    attestationType: "none",
    excludeCredentials: keys.map((k) => ({ id: k.id, transports: k.transports as AuthenticatorTransportFuture[] | undefined })),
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
  };
  const addr = email.toLowerCase();
  await change(email, (doc) => {
    const keys = (doc[addr] || []).filter((k) => k.id !== key.id);
    if (keys.length >= PASSKEYS_MAX) throw new Error("too-many-keys");
    doc[addr] = [...keys, key];
  });
}

/** Step 1 of a check-in: asks the phone to unlock one of this person's keys. Throws "no-keys" when there are none. */
export async function authenticationOptions(email: string, purpose = "check"): Promise<PublicKeyCredentialRequestOptionsJSON> {
  const keys = await passkeysOf(email);
  if (!keys.length) throw new Error("no-keys");
  const { rpID } = await site();
  const options = await generateAuthenticationOptions({
    rpID,
    userVerification: "required",
    allowCredentials: keys.map((k) => ({ id: k.id, transports: k.transports as AuthenticatorTransportFuture[] | undefined })),
  });
  await setChallenge(email, purpose, options.challenge);
  return options;
}

/** Step 2 of a check-in: true when one of this person's keys signed the challenge with their finger or face. */
export async function verifyAuthentication(email: string, response: AuthenticationResponseJSON, purpose = "check"): Promise<boolean> {
  const challenge = await takeChallenge(email, purpose);
  if (!challenge) throw new Error("expired");
  const keys = await passkeysOf(email);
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
