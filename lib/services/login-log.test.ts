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

});

describe("client address", () => {
  it("on Vercel is Vercel's own header, whatever else the visitor sends", async () => {
    const forged = { "cf-connecting-ip": "203.0.113.7", "x-forwarded-for": "203.0.113.8", "x-real-ip": "203.0.113.9" };
    expect(await clientIp(new Headers({ ...forged, "x-vercel-forwarded-for": "198.51.100.2" }))).toBe("198.51.100.2");
  });

  it("does not believe the Cloudflare header without a valid Access token", async () => {
    vi.stubEnv("CF_ACCESS_TEAM", "mendeez");
    vi.stubEnv("CF_ACCESS_AUD", "aud-1");
    const h = new Headers({ "cf-connecting-ip": "203.0.113.7", "cf-access-jwt-assertion": "a.b.c", "x-vercel-forwarded-for": "198.51.100.2" });
    expect(await clientIp(h)).toBe("198.51.100.2");
  });

  it("off Vercel takes the first hop of x-forwarded-for, then x-real-ip, then nothing", async () => {
    expect(await clientIp(new Headers({ "x-forwarded-for": "198.51.100.2, 10.0.0.1" }))).toBe("198.51.100.2");
    expect(await clientIp(new Headers({ "x-real-ip": "192.0.2.9" }))).toBe("192.0.2.9");
    expect(await clientIp(new Headers())).toBe("");
  });
});
