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

/** Reads the configuration from an environment. Never throws; use the assert functions for the checks a feature needs. */
export function readConfig(env: Env): AppConfig {
  return {
    authSecret: env.AUTH_SECRET || "",
    ownerEmail: (env.LOGIN_EMAIL || "").trim().toLowerCase(),
    isProduction: env.NODE_ENV === "production",
    shopWritesOpen: flag(env.SHOP_WRITES_OPEN, true),
    readonlyModules: parseFrozen(env.NEW_APP_READONLY_MODULES),
    db: readDb(env),
  };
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
