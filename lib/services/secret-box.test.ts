import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The settings documents, kept in memory. The version stamp changes with every save, as in the real table.
const store = vi.hoisted(() => ({ docs: {} as Record<string, unknown>, version: 1, saves: 0 }));
vi.mock("@/lib/live/app-config", () => ({
  readAppConfigRow: async (key: string) => (store.docs[key] ? { value: structuredClone(store.docs[key]), updated_at: String(store.version), updated_by: null } : null),
  writeAppConfigIf: async (key: string, value: unknown, _by: string, seen: string | null) => {
    if (seen !== String(store.version)) return false;
    store.docs[key] = value;
    store.version++;
    store.saves++;
    return true;
  },
}));

import { AD_TOKENS_KEY } from "@/lib/constants";
import { adConnections, disconnect, forgetLiveAdFigures, liveAdFigures } from "@/lib/live/ad-connect";
import { onOldKey, openSealed, resealed, seal } from "@/lib/services/secret-box";

const NEW_KEY = "a-key-of-its-own-with-more-than-32-characters";
type Tokens = Record<string, { sealed: string; by: string; at: string }>;
const tokens = () => store.docs[AD_TOKENS_KEY] as Tokens;
const entry = (secret: string) => ({ sealed: seal(secret), by: "a@x.com", at: "2026-12-01T00:00:00Z" });

beforeEach(() => {
  vi.stubEnv("AUTH_SECRET", "test-secret-of-sixteen-plus");
  store.docs = {};
  store.saves = 0;
  forgetLiveAdFigures();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("the key that seals ad tokens", () => {
  it("is the session secret until TOKEN_SEAL_KEY is set, and a short key does not count", () => {
    expect(seal("t")).toMatch(/^v1\./);
    vi.stubEnv("TOKEN_SEAL_KEY", "short");
    expect(seal("t")).toMatch(/^v1\./);
    expect(onOldKey(seal("t"))).toBe(false);
  });

  it("still opens a token sealed with the old key, and seals it again with the new one", () => {
    const old = seal("refresh-token");
    vi.stubEnv("TOKEN_SEAL_KEY", NEW_KEY);
    expect(openSealed(old)).toBe("refresh-token");
    expect(onOldKey(old)).toBe(true);
    const next = resealed(old);
    expect(next).toMatch(/^v2\./);
    expect(openSealed(next)).toBe("refresh-token");
    expect(resealed(next)).toBe(next);
    // from now on the session secret can change without disconnecting anything
    vi.stubEnv("AUTH_SECRET", "another-secret-of-sixteen-plus");
    expect(openSealed(next)).toBe("refresh-token");
    expect(openSealed(old)).toBeNull();
    // a token that does not open is left as it was
    expect(resealed(old)).toBe(old);
  });

  it("does not open a new token without its key, or a changed one", () => {
    vi.stubEnv("TOKEN_SEAL_KEY", NEW_KEY);
    const sealed = seal("t");
    expect(openSealed(sealed.replace(/^v2/, "v1"))).toBeNull();
    vi.stubEnv("TOKEN_SEAL_KEY", "");
    expect(openSealed(sealed)).toBeNull();
  });
});

describe("moving the connected channels to the new key", () => {
  it("happens to every channel when the document is saved, and nothing is disconnected", async () => {
    store.docs[AD_TOKENS_KEY] = { tiktok: entry("tt"), snapchat: entry("sc"), google: entry("gg") };
    vi.stubEnv("TOKEN_SEAL_KEY", NEW_KEY);
    await disconnect("google", "a@x.com");
    expect(Object.keys(tokens())).toEqual(["tiktok", "snapchat"]);
    expect(openSealed(tokens().tiktok.sealed)).toBe("tt");
    expect(openSealed(tokens().snapchat.sealed)).toBe("sc");
    expect(tokens().tiktok.sealed).toMatch(/^v2\./);
    expect((await adConnections()).filter((c) => c.connected).map((c) => c.broken)).toEqual([false, false]);
  });

  it("happens when a token is used, once", async () => {
    store.docs[AD_TOKENS_KEY] = { tiktok: entry("tt") };
    for (const k of ["TIKTOK_APP_ID", "TIKTOK_APP_SECRET"]) vi.stubEnv(k, "x");
    const sent: string[] = [];
    vi.stubGlobal("fetch", async (_url: string, init: { headers: Record<string, string> }) => {
      sent.push(init.headers["Access-Token"]);
      return new Response(JSON.stringify({ code: 0, data: { list: [] } }));
    });
    await liveAdFigures("tiktok");
    expect(store.saves).toBe(0);
    vi.stubEnv("TOKEN_SEAL_KEY", NEW_KEY);
    forgetLiveAdFigures();
    await liveAdFigures("tiktok");
    forgetLiveAdFigures();
    await liveAdFigures("tiktok");
    expect(store.saves).toBe(1);
    expect(tokens().tiktok.sealed).toMatch(/^v2\./);
    expect(new Set(sent)).toEqual(new Set(["tt"]));
  });
});
