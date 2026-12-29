import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHmac } from "node:crypto";
import { openShortOwner, readSession, readSessionId, signSession, signShort, userKey } from "@/lib/services/auth";

const SECRET = "test-secret-of-sixteen-plus";
const SID = "3f2b8c1e-9d4a-4e7b-8a2c-1b2c3d4e5f60";

/** A cookie signed with the right secret, whatever it holds: what an older version of the app could have issued. */
const signed = (payload: object) => {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${body}.${createHmac("sha256", SECRET).update(body).digest("base64url")}`;
};

beforeEach(() => {
  vi.stubEnv("AUTH_SECRET", SECRET);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("session tokens", () => {
  it("round-trips the email it was signed for", () => {
    expect(readSession(signSession("person@example.com", SID))).toBe("person@example.com");
  });

  it("rejects a token with a changed payload", () => {
    const token = signSession("person@example.com", SID);
    const [, sig] = token.split(".");
    const forged = Buffer.from(JSON.stringify({ email: "boss@example.com", exp: Date.now() + 60_000 })).toString("base64url");
    expect(readSession(`${forged}.${sig}`)).toBeNull();
  });

  it("rejects a token signed with a different secret", () => {
    const token = signSession("person@example.com", SID);
    vi.stubEnv("AUTH_SECRET", "another-secret-of-sixteen-plus");
    expect(readSession(token)).toBeNull();
  });

  it("rejects an expired token", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
    const token = signSession("person@example.com", SID);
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
    expect(() => signSession("person@example.com", SID)).toThrow(/AUTH_SECRET/);
  });
});

describe("a session without an id", () => {
  const now = Date.now();
  const good = { email: "person@example.com", iat: now, exp: now + 60_000 };

  it("is never signed", () => {
    expect(() => signSession("person@example.com", "")).toThrow(/sign-in record/);
    expect(() => signSession("person@example.com", "not-a-uuid")).toThrow(/sign-in record/);
  });

  it("is refused in an existing cookie, although the signature is right", () => {
    expect(readSession(signed({ ...good, sid: SID }))).toBe("person@example.com");
    for (const sid of [undefined, null, "", "not-a-uuid", 7]) {
      expect(readSession(signed({ ...good, sid }))).toBeNull();
      expect(readSessionId(signed({ ...good, sid }))).toBeNull();
    }
  });
});

describe("a signed step", () => {
  it("says whose it is, and only for its own purpose", () => {
    const token = signShort("person@example.com", "code-step", "123", 60_000);
    expect(openShortOwner(token, "code-step")).toEqual({ email: "person@example.com", value: "123" });
    // the code screen's cookie must never pass for the fingerprint step's
    expect(openShortOwner(token, "mfa")).toBeNull();
    const [, sig] = token.split(".");
    const forged = Buffer.from(JSON.stringify({ e: "boss@example.com", p: "code-step", v: "123", x: Date.now() + 60_000 })).toString("base64url");
    expect(openShortOwner(`${forged}.${sig}`, "code-step")).toBeNull();
    for (const bad of [undefined, null, "", "x", "x.y"]) expect(openShortOwner(bad, "code-step")).toBeNull();
  });
});

describe("a person's key in a web address", () => {
  it("is the same for every spelling, differs per person, and holds no email", () => {
    expect(userKey(" Person@Example.com ")).toBe(userKey("person@example.com"));
    expect(userKey("person@example.com")).not.toBe(userKey("other@example.com"));
    expect(userKey("person@example.com")).toMatch(/^[\w-]{16}$/);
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
