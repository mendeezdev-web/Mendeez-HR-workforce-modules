import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readSession, signSession } from "@/lib/services/auth";

const SECRET = "test-secret-of-sixteen-plus";

beforeEach(() => {
  vi.stubEnv("AUTH_SECRET", SECRET);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("session tokens", () => {
  it("round-trips the email it was signed for", () => {
    expect(readSession(signSession("person@example.com"))).toBe("person@example.com");
  });

  it("rejects a token with a changed payload", () => {
    const token = signSession("person@example.com");
    const [, sig] = token.split(".");
    const forged = Buffer.from(JSON.stringify({ email: "boss@example.com", exp: Date.now() + 60_000 })).toString("base64url");
    expect(readSession(`${forged}.${sig}`)).toBeNull();
  });

  it("rejects a token signed with a different secret", () => {
    const token = signSession("person@example.com");
    vi.stubEnv("AUTH_SECRET", "another-secret-of-sixteen-plus");
    expect(readSession(token)).toBeNull();
  });

  it("rejects an expired token", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
    const token = signSession("person@example.com");
    vi.setSystemTime(new Date("2026-01-01T13:00:00Z"));
    expect(readSession(token)).toBeNull();
  });

  it("rejects missing or malformed tokens", () => {
    expect(readSession(undefined)).toBeNull();
    expect(readSession("")).toBeNull();
    expect(readSession("no-dot-here")).toBeNull();
  });

  it("refuses to sign when the secret is missing or too short", () => {
    vi.stubEnv("AUTH_SECRET", "short");
    expect(() => signSession("person@example.com")).toThrow(/AUTH_SECRET/);
  });
});

describe("session cookie options", () => {
  it("sets Secure only in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.resetModules();
    const prod = await import("@/lib/services/auth");
    expect(prod.SESSION_COOKIE_OPTIONS.secure).toBe(true);
    expect(prod.SESSION_COOKIE_OPTIONS.httpOnly).toBe(true);
    expect(prod.SESSION_COOKIE_OPTIONS.sameSite).toBe("lax");

    vi.stubEnv("NODE_ENV", "development");
    vi.resetModules();
    const dev = await import("@/lib/services/auth");
    expect(dev.SESSION_COOKIE_OPTIONS.secure).toBe(false);
  });
});
