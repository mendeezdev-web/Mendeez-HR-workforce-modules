import { generateKeyPairSync, createHmac, sign, type KeyObject } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Access tokens signed with a key made here; the team's key page is answered by a stub.
const TEAM = "mendeez.cloudflareaccess.com";
const AUD = "aud-of-the-dashboard";
const real = generateKeyPairSync("rsa", { modulusLength: 2048 });
const other = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = (k: KeyObject, kid: string) => ({ ...k.export({ format: "jwk" }), kid, alg: "RS256", use: "sig" });

const part = (v: object) => Buffer.from(JSON.stringify(v)).toString("base64url");
const now = () => Math.floor(Date.now() / 1000);
const claims = () => ({ iss: `https://${TEAM}`, aud: [AUD], exp: now() + 600, nbf: now() - 5, email: "person@example.com" });
function token(body: object = claims(), head: object = { alg: "RS256", kid: "k1" }, key = real.privateKey) {
  const text = `${part(head)}.${part(body)}`;
  return `${text}.${sign("RSA-SHA256", Buffer.from(text), key).toString("base64url")}`;
}
const withToken = (t: string, more: Record<string, string> = {}) => new Headers({ "cf-access-jwt-assertion": t, ...more });

let served: object[] | null;
const fetchKeys = vi.fn(async (_url: string) => {
  if (!served) throw new Error("no network");
  return new Response(JSON.stringify({ keys: served }));
});
let access: typeof import("@/lib/services/cf-access");

beforeEach(async () => {
  served = [jwk(real.publicKey, "k1")];
  fetchKeys.mockClear();
  vi.stubGlobal("fetch", fetchKeys);
  vi.stubEnv("CF_ACCESS_TEAM", "mendeez");
  vi.stubEnv("CF_ACCESS_AUD", AUD);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.resetModules(); // a fresh server: no keys held
  access = await import("@/lib/services/cf-access");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("a Cloudflare Access token", () => {
  it("is accepted when the team signed it for this application", async () => {
    expect(await access.accessVerified(withToken(token()))).toBe(true);
    expect(await access.accessVerified(withToken(token({ ...claims(), aud: AUD })))).toBe(true);
    expect(fetchKeys).toHaveBeenCalledTimes(1);
    expect(fetchKeys.mock.calls[0][0]).toBe(`https://${TEAM}/cdn-cgi/access/certs`);
  });

  it("is refused when any part of it is wrong", async () => {
    const good = token();
    const [h, , s] = good.split(".");
    const text = `${part({ alg: "HS256", kid: "k1" })}.${part(claims())}`;
    const bad: Record<string, string> = {
      "signed by another key": token(claims(), { alg: "RS256", kid: "k1" }, other.privateKey),
      "changed after signing": `${h}.${part({ ...claims(), email: "boss@example.com" })}.${s}`,
      "for another application": token({ ...claims(), aud: ["another"] }),
      "no application": token({ ...claims(), aud: undefined }),
      "from another team": token({ ...claims(), iss: "https://evil.cloudflareaccess.com" }),
      "expired": token({ ...claims(), exp: now() - 1 }),
      "no end": token({ ...claims(), exp: undefined }),
      "not valid yet": token({ ...claims(), nbf: now() + 3600 }),
      "no algorithm": `${part({ alg: "none", kid: "k1" })}.${part(claims())}.`,
      "a shared-secret algorithm": `${text}.${createHmac("sha256", real.publicKey.export({ type: "spki", format: "pem" })).update(text).digest("base64url")}`,
      "an unknown key": token(claims(), { alg: "RS256", kid: "k9" }),
      "not a token": "a.b.c",
      "two parts": `${h}.${s}`,
    };
    for (const [why, t] of Object.entries(bad)) expect(await access.accessVerified(withToken(t)), why).toBe(false);
    expect(await access.accessVerified(new Headers())).toBe(false);
  });

  it("proves nothing while Access is not set up, and Cloudflare is not asked", async () => {
    vi.stubEnv("CF_ACCESS_AUD", "");
    expect(await access.accessVerified(withToken(token()))).toBe(false);
    expect(fetchKeys).not.toHaveBeenCalled();
  });

  it("with made-up key names does not make the server call Cloudflare each time", async () => {
    await access.accessVerified(withToken(token()));
    for (let i = 0; i < 20; i++) await access.accessVerified(withToken(token(claims(), { alg: "RS256", kid: `x${i}` })));
    expect(fetchKeys).toHaveBeenCalledTimes(1);
  });

  it("follows a change of keys, and keeps the old keys while Cloudflare cannot be reached", async () => {
    vi.useFakeTimers({ now: Date.now() });
    expect(await access.accessVerified(withToken(token()))).toBe(true);
    vi.setSystemTime(Date.now() + 2 * 3600_000);
    served = null;
    expect(await access.accessVerified(withToken(token()))).toBe(true);
    vi.setSystemTime(Date.now() + 2 * 60_000);
    served = [jwk(other.publicKey, "k2")];
    expect(await access.accessVerified(withToken(token(claims(), { alg: "RS256", kid: "k2" }, other.privateKey)))).toBe(true);
    expect(await access.accessVerified(withToken(token()))).toBe(false);
  });
});

describe("what depends on it", () => {
  it("the visitor's address comes from Cloudflare only with a valid token", async () => {
    const { clientIp } = await import("@/lib/services/login-log");
    const from = { "cf-connecting-ip": "203.0.113.7", "x-vercel-forwarded-for": "198.51.100.2" };
    expect(await clientIp(withToken(token(), from))).toBe("203.0.113.7");
    expect(await clientIp(withToken(token({ ...claims(), exp: now() - 1 }), from))).toBe("198.51.100.2");
    expect(await clientIp(new Headers(from))).toBe("198.51.100.2");
  });

  it("the front door is open to everyone until CF_ACCESS_REQUIRED is on, then only with a token", async () => {
    const open = (h: Headers) => access.frontDoorOpen(async () => h);
    expect(await open(new Headers())).toBe(true);
    vi.stubEnv("CF_ACCESS_REQUIRED", "true");
    expect(await open(new Headers())).toBe(false);
    expect(await open(withToken(token()))).toBe(true);
    // half set up: closed, not open by accident
    vi.stubEnv("CF_ACCESS_TEAM", "");
    expect(await open(withToken(token()))).toBe(false);
  });
});
