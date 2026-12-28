import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readSession, readSessionId, signSession } from "@/lib/services/auth";
import { clientIp } from "@/lib/services/login-log";

const SECRET = "test-secret-of-sixteen-plus";
const SID = "3f2b8c1e-9d4a-4e7b-8a2c-1b2c3d4e5f60";

beforeEach(() => {
  vi.stubEnv("AUTH_SECRET", SECRET);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("session id in the cookie", () => {
  it("returns the login row id it was signed with", () => {
    expect(readSessionId(signSession("person@example.com", SID))).toBe(SID);
  });

  it("still reads the email from a token that carries an id", () => {
    expect(readSession(signSession("person@example.com", SID))).toBe("person@example.com");
  });

  it("returns null for an old token with no id", () => {
    expect(readSessionId(signSession("person@example.com"))).toBeNull();
  });

  it("rejects an id that is not a uuid", () => {
    expect(readSessionId(signSession("person@example.com", "not-a-uuid"))).toBeNull();
  });
});

describe("client address", () => {
  it("ignores a Cloudflare header, which any caller can send", () => {
    const h = new Headers({ "cf-connecting-ip": "203.0.113.7", "x-forwarded-for": "198.51.100.2" });
    expect(clientIp(h)).toBe("198.51.100.2");
  });

  it("takes the first hop of x-forwarded-for", () => {
    const h = new Headers({ "x-forwarded-for": "198.51.100.2, 10.0.0.1" });
    expect(clientIp(h)).toBe("198.51.100.2");
  });

  it("falls back to x-real-ip, then empty", () => {
    expect(clientIp(new Headers({ "x-real-ip": "192.0.2.9" }))).toBe("192.0.2.9");
    expect(clientIp(new Headers())).toBe("");
  });
});
