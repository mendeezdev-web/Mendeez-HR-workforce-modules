// Staff logins: the mobile number a person signs in with, their mobile password, and the HR employee ID that links
// the login to their payroll row (pay, leave, attendance on My profile).
//
// One app_config document (STAFF_LOGINS_KEY) keyed by lower-case email: every login in the app is still an email
// (app_users), so a staff member added by mobile number only gets a made-up address (STAFF_EMAIL_DOMAIN) that never
// receives mail. Writes check that nobody saved in between and retry once.
//
// Passwords are stored as scrypt hashes, never as text. Server-only.
import { STAFF_EMAIL_DOMAIN, STAFF_LOGINS_KEY, STAFF_PASSWORD_MIN } from "@/lib/constants";
import type { StaffLogin } from "@/lib/types";
import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { readAppConfig, readAppConfigRow, writeAppConfigIf } from "@/lib/live/app-config";

type Doc = Record<string, StaffLogin>;

/**
 * A Pakistani mobile number as 03XXXXXXXXX, from the ways people type it (+92 300 1234567, 923001234567,
 * 3001234567, 0300-1234567). Empty when it is not a mobile number.
 */
export function normMobile(raw: string): string {
  let d = String(raw || "").replace(/\D/g, "");
  if (d.startsWith("0092")) d = d.slice(4);
  else if (d.startsWith("92") && d.length === 12) d = d.slice(2);
  if (d.length === 10 && d.startsWith("3")) d = `0${d}`;
  return /^03\d{9}$/.test(d) ? d : "";
}

/** The made-up login email for a staff member added by mobile number only. */
export function staffEmailFor(mobile: string): string {
  return `${mobile}@${STAFF_EMAIL_DOMAIN}`;
}

export function isStaffEmail(email: string): boolean {
  return email.toLowerCase().endsWith(`@${STAFF_EMAIL_DOMAIN}`);
}

function scryptKey(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => scrypt(password, salt, 64, (err, key) => (err ? reject(err) : resolve(key))));
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scryptKey(password, salt);
  return `s1$${salt.toString("base64url")}$${key.toString("base64url")}`;
}

export async function checkPassword(password: string, hash: string | undefined): Promise<boolean> {
  const [v, salt, key] = String(hash || "").split("$");
  if (v !== "s1" || !salt || !key) return false;
  const want = Buffer.from(key, "base64url");
  const got = await scryptKey(password, Buffer.from(salt, "base64url"));
  return want.length === got.length && timingSafeEqual(want, got);
}

export async function readStaffLogins(opts?: { fresh?: boolean }): Promise<Doc> {
  return (await readAppConfig<Doc>(STAFF_LOGINS_KEY, opts)) || {};
}

export async function staffLoginOf(email: string): Promise<StaffLogin | null> {
  return (await readStaffLogins())[email.toLowerCase()] || null;
}

/** The login email for a mobile number, or "" when no login has that number. Read fresh: sign-in must not lag. */
export async function emailForMobile(mobile: string): Promise<string> {
  const m = normMobile(mobile);
  if (!m) return "";
  const doc = await readStaffLogins({ fresh: true });
  return Object.keys(doc).find((e) => doc[e].mobile === m) || "";
}

async function change(by: string, edit: (doc: Doc) => void): Promise<void> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const row = await readAppConfigRow<Doc>(STAFF_LOGINS_KEY);
    const doc: Doc = { ...(row?.value || {}) };
    edit(doc);
    if (await writeAppConfigIf(STAFF_LOGINS_KEY, doc, by, row?.updated_at ?? null)) return;
  }
  throw new Error("busy");
}

export function checkStaffPassword(password: string): void {
  if (password.length < STAFF_PASSWORD_MIN) throw new Error("short-password");
  if (password.length > 128) throw new Error("long-password");
}

/**
 * Sets one login's mobile number and employee ID, and the password when one is given. Throws "bad-mobile",
 * "mobile-taken" (another login has the number), "short-password" or "busy".
 */
export async function saveStaffLogin(
  email: string,
  input: { mobile: string; employee_id: string; password?: string },
  by: string,
): Promise<void> {
  const addr = email.toLowerCase();
  const mobile = normMobile(input.mobile);
  if (input.mobile.trim() && !mobile) throw new Error("bad-mobile");
  const employeeId = input.employee_id.trim().slice(0, 30);
  const hash = input.password ? (checkStaffPassword(input.password), await hashPassword(input.password)) : null;
  const now = new Date().toISOString();
  await change(by, (doc) => {
    if (mobile && Object.keys(doc).some((e) => e !== addr && doc[e].mobile === mobile)) throw new Error("mobile-taken");
    const old = doc[addr] || { mobile: "", employee_id: "" };
    doc[addr] = {
      ...old,
      mobile,
      employee_id: employeeId,
      ...(hash ? { hash, pass_at: now } : {}),
      updated_at: now,
      updated_by: by,
    };
  });
}

/** A person changing their own mobile password. Throws "short-password", "no-login" or "busy". */
export async function setOwnPassword(email: string, password: string): Promise<void> {
  checkStaffPassword(password);
  const hash = await hashPassword(password);
  const addr = email.toLowerCase();
  await change(email, (doc) => {
    if (!doc[addr]?.mobile) throw new Error("no-login");
    doc[addr] = { ...doc[addr], hash, pass_at: new Date().toISOString(), updated_at: new Date().toISOString(), updated_by: email };
  });
}

/** HR (or the owner) may reset the password of a staff-role login, and of nobody else. */
export function mayResetStaff(actorRole: string, targetRole: string): boolean {
  return (actorRole === "hr" || actorRole === "owner") && targetRole === "staff";
}

/** Sets a new password on a login that already signs in by mobile. Who may ask is the caller's check (mayResetStaff). */
export async function resetPassword(email: string, password: string, by: string): Promise<void> {
  checkStaffPassword(password);
  const hash = await hashPassword(password);
  const addr = email.toLowerCase();
  const now = new Date().toISOString();
  await change(by, (doc) => {
    if (!doc[addr]?.mobile) throw new Error("no-login");
    doc[addr] = { ...doc[addr], hash, pass_at: now, updated_at: now, updated_by: by };
  });
}

/** Mobile sign-in check: the email for this number when the password matches, else "". Read fresh: no lag. */
export async function mobileSignIn(mobile: string, password: string): Promise<string> {
  const m = normMobile(mobile);
  const doc = m ? await readStaffLogins({ fresh: true }) : {};
  const email = Object.keys(doc).find((e) => doc[e].mobile === m) || "";
  // A number without a login still spends the time of a real check, so the answer time does not reveal which exist.
  const ok = await checkPassword(password, email ? doc[email].hash : "s1$AAAAAAAAAAAAAAAAAAAAAA$AAAA");
  return email && ok ? email : "";
}

/** Links a login to an HR employee ID without touching its mobile number or password ("" unlinks). Throws "busy". */
export async function linkEmployee(email: string, employeeId: string, by: string): Promise<void> {
  const addr = email.toLowerCase();
  const id = employeeId.trim().slice(0, 30);
  const now = new Date().toISOString();
  await change(by, (doc) => {
    const old = doc[addr] || { mobile: "", employee_id: "" };
    doc[addr] = { ...old, employee_id: id, updated_at: now, updated_by: by };
  });
}

/** Sets the one shop or office a person checks in at ("" = the shop their login is locked to). Throws "busy". */
export async function setCheckInPlace(email: string, place: string, by: string): Promise<void> {
  const addr = email.toLowerCase();
  await change(by, (doc) => {
    doc[addr] = { ...(doc[addr] || { mobile: "", employee_id: "" }), place, updated_at: new Date().toISOString(), updated_by: by };
  });
}

/** The login email linked to an HR employee ID, or "". */
export async function emailOfEmployee(employeeId: string): Promise<string> {
  const id = employeeId.trim();
  if (!id) return "";
  const doc = await readStaffLogins();
  return Object.keys(doc).find((e) => doc[e].employee_id.trim() === id) || "";
}
