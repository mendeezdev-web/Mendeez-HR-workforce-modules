// Typed application configuration. Every environment variable the app reads goes through here, so the names, defaults
// and checks live in one place.
//
// Reading and checking are separate. readConfig is a pure function of the environment it is given, and it never throws,
// so a feature that needs only one setting (such as the owner's email) is not blocked by another. The checks that a
// feature depends on are explicit: assertAuthSecret runs where sessions are signed, and instrumentation.ts runs it once
// when the server starts, so a missing or weak secret stops the server instead of failing on the first sign-in.

export type DbConfig = {
  host: string;
  port: number;
  user: string;
  password: string;
  /** TLS to SQL Server. Off unless DB_ENCRYPT=true, because the server may not offer TLS. */
  encrypt: boolean;
  trustServerCertificate: boolean;
};

export type AppConfig = {
  /** HMAC key for session cookies. Checked by assertAuthSecret, not by readConfig. */
  authSecret: string;
  /** The owner's login email (lowercase). Empty when not set. The owner can open every screen except the CEO room. */
  ownerEmail: string;
  isProduction: boolean;
  /** Null when the SQL Server settings are incomplete; the reporting screens then show "not configured". */
  db: DbConfig | null;
};

export const MIN_AUTH_SECRET_LENGTH = 16;

type Env = Record<string, string | undefined>;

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
  };
}

/** Reads the configuration from an environment. Never throws; use the assert functions for the checks a feature needs. */
export function readConfig(env: Env): AppConfig {
  return {
    authSecret: env.AUTH_SECRET || "",
    ownerEmail: (env.LOGIN_EMAIL || "").trim().toLowerCase(),
    isProduction: env.NODE_ENV === "production",
    db: readDb(env),
  };
}

export function getConfig(): AppConfig {
  return readConfig(process.env);
}

/** Returns the session secret, or throws with the reason it cannot be used. */
export function assertAuthSecret(secret: string): string {
  if (secret.length < MIN_AUTH_SECRET_LENGTH) {
    throw new Error(`AUTH_SECRET must be set and at least ${MIN_AUTH_SECRET_LENGTH} characters long`);
  }
  return secret;
}
