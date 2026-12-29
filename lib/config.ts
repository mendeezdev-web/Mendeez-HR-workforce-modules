// Typed application configuration. Every environment variable the app reads goes through here, so the names, defaults
// and checks live in one place.
//
// Reading and checking are separate. readConfig is a pure function of the environment it is given, and it never throws,
// so a feature that needs only one setting (such as the owner's email) is not blocked by another. The checks that a
// feature depends on are explicit: assertAuthSecret runs where sessions are signed, and instrumentation.ts runs it once
// when the server starts, so a missing or weak secret stops the server instead of failing on the first sign-in.

import { MIN_AUTH_SECRET_LENGTH } from "@/lib/constants";
import { parseFrozen } from "@/lib/module-freeze";
import type { AppConfig, DbConfig, Env } from "@/lib/types";

function flag(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value.trim() === "") return fallback;
  return value.trim().toLowerCase() === "true";
}

/** A TCP port from DB_PORT. Empty means the default 1433. Anything that is not a whole number from 1 to 65535 is null. */
function readPort(value: string | undefined): number | null {
  const raw = (value ?? "").trim();
  if (raw === "") return 1433;
  if (!/^\d+$/.test(raw)) return null;
  const port = Number(raw);
  return port >= 1 && port <= 65535 ? port : null;
}

/**
 * Null when the settings are incomplete or DB_PORT is invalid. An invalid port makes the database "not configured"
 * rather than passing NaN to the driver, so the cause shows up as the setting that is wrong.
 */
function readDb(env: Env): DbConfig | null {
  const host = env.DB_HOST?.trim();
  const user = env.DB_USER?.trim();
  const password = env.DB_PASSWORD;
  if (!host || !user || !password) return null;
  const port = readPort(env.DB_PORT);
  if (port === null) return null;
  return {
    host,
    port,
    user,
    password,
    encrypt: flag(env.DB_ENCRYPT, false),
    // Trust unless the value is exactly "false", as before. Any other value, including "0" or "no", keeps trust on.
    trustServerCertificate: (env.DB_TRUST_SERVER_CERT ?? "").trim().toLowerCase() !== "false",
    tlsLegacy: flag(env.DB_TLS_LEGACY, false),
  };
}

/** A real calendar date as YYYY-MM-DD, or "" for anything else. */
function readDay(value: string | undefined): string {
  const raw = (value ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return "";
  const at = new Date(`${raw}T00:00:00Z`);
  return !Number.isNaN(at.getTime()) && at.toISOString().slice(0, 10) === raw ? raw : "";
}

/** The team's address from CF_ACCESS_TEAM: "mendeez", "mendeez.cloudflareaccess.com" and the https:// form all work. */
function readAccessTeam(value: string | undefined): string {
  const raw = (value ?? "").trim().toLowerCase().replace(/^https:\/\//, "").replace(/\/+$/, "");
  const host = raw && !raw.includes(".") ? `${raw}.cloudflareaccess.com` : raw;
  return /^[a-z0-9-]+\.cloudflareaccess\.com$/.test(host) ? host : "";
}

const TOKEN_SEAL_KEY_MIN = 32;

function readSealKey(value: string | undefined): string {
  const raw = (value ?? "").trim();
  return raw.length >= TOKEN_SEAL_KEY_MIN ? raw : "";
}

/** Reads the configuration from an environment. Never throws; use the assert functions for the checks a feature needs. */
export function readConfig(env: Env): AppConfig {
  return {
    authSecret: env.AUTH_SECRET || "",
    ownerEmail: (env.LOGIN_EMAIL || "").trim().toLowerCase(),
    isProduction: env.NODE_ENV === "production",
    shopWritesOpen: flag(env.SHOP_WRITES_OPEN, true),
    readonlyModules: parseFrozen(env.NEW_APP_READONLY_MODULES),
    // On unless the value is exactly "false": a typo must not give the head-office passwords back.
    blockHeadOfficePassword: (env.BLOCK_ADMIN_PASSWORD ?? "").trim().toLowerCase() !== "false",
    shopPasswordUntil: readDay(env.SHOP_PASSWORD_UNTIL),
    accessTeam: readAccessTeam(env.CF_ACCESS_TEAM),
    accessAud: (env.CF_ACCESS_AUD ?? "").trim(),
    accessRequired: flag(env.CF_ACCESS_REQUIRED, false),
    tokenSealKey: readSealKey(env.TOKEN_SEAL_KEY),
    db: readDb(env),
  };
}

/** Sign-in settings that are set but do not do what they look like, for the start-up log. Names only, never values. */
export function signInSettingProblems(env: Env): string[] {
  const c = readConfig(env);
  const set = (name: string) => (env[name] ?? "").trim() !== "";
  const out: string[] = [];
  if (set("SHOP_PASSWORD_UNTIL") && !c.shopPasswordUntil) out.push("SHOP_PASSWORD_UNTIL is not a date like 2027-01-31, so shop passwords have no end date");
  if (set("CF_ACCESS_TEAM") && !c.accessTeam) out.push("CF_ACCESS_TEAM is not a Cloudflare Access team, so no Access token can be checked");
  if (c.accessRequired && !(c.accessTeam && c.accessAud)) out.push("CF_ACCESS_REQUIRED is on without CF_ACCESS_TEAM and CF_ACCESS_AUD, so nobody can sign in");
  if (set("TOKEN_SEAL_KEY") && !c.tokenSealKey) out.push(`TOKEN_SEAL_KEY is shorter than ${TOKEN_SEAL_KEY_MIN} characters, so it is not used`);
  return out;
}

export function getConfig(): AppConfig {
  return readConfig(process.env);
}

/** Why a secret is weaker than it should be, or "" when it is fine. Used for a warning at start-up and for the owner's notice topic. */
export function weakSecretReason(secret: string, minLength = 32): string {
  const s = secret.trim();
  if (!s) return "is not set";
  if (s.length < minLength) return `is only ${s.length} characters (use at least ${minLength})`;
  if (/^(change[-_ ]?me|secret|password|test|example|dev|local|default|xxx+|1234)/i.test(s)) return "looks like a placeholder";
  if (new Set(s).size < 8) return "has too few different characters";
  return "";
}

/** Returns the session secret, or throws with the reason it cannot be used. */
export function assertAuthSecret(secret: string): string {
  if (secret.length < MIN_AUTH_SECRET_LENGTH) {
    throw new Error(`AUTH_SECRET must be set and at least ${MIN_AUTH_SECRET_LENGTH} characters long`);
  }
  return secret;
}
