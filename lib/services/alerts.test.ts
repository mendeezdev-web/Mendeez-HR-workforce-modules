import { generateKeyPairSync, randomBytes } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The bell and the pop-ups, with the database and the push service in memory.

const h = vi.hoisted(() => ({
  tables: {} as Record<string, Record<string, unknown>[]>,
  queries: [] as string[],
  sent: [] as { endpoint: string; message: string; urgency: string }[],
  status: {} as Record<string, number>,
  down: "",
  off: "",
}));
vi.mock("web-push", () => {
  class WebPushError extends Error {
    statusCode: number;
    constructor(code: number) {
      super("push");
      this.statusCode = code;
    }
  }
  return {
    WebPushError,
    default: {
      sendNotification: async (d: { endpoint: string }, message: string, o: { urgency: string }) => {
        if (h.status[d.endpoint]) throw new WebPushError(h.status[d.endpoint]);
        h.sent.push({ endpoint: d.endpoint, message, urgency: o.urgency });
      },
    },
  };
});
vi.mock("@/lib/access", () => ({ person: (e: string) => ({ "tech@example.com": { role: "techmaster", active: true }, "shop@example.com": { role: "outlet", active: true } })[e] ?? null }));
vi.mock("@/lib/access-store", () => ({ refreshAccess: async () => {}, isSignInAllowed: (e: string) => e !== h.off }));
vi.mock("@/lib/api/db", () => ({
  eq: (v: string | number) => `eq.${encodeURIComponent(String(v))}`,
  dbSelect: async (table: string, q: string) => {
    if (h.down) throw new Error(h.down);
    h.queries.push(`${table}?${decodeURIComponent(q)}`);
    return h.tables[table] ?? [];
  },
  dbInsert: async (table: string, rows: Record<string, unknown>[]) => {
    if (h.down) throw new Error(h.down);
    (h.tables[table] ??= []).push(...rows);
    return rows;
  },
  dbUpdate: async (table: string, q: string) => (h.queries.push(`${table}!${decodeURIComponent(q)}`), []),
  dbUpsert: async (table: string, rows: Record<string, unknown>[]) => void (h.tables[table] ??= []).push(...rows),
  dbDelete: async (table: string, q: string) => {
    h.tables[table] = (h.tables[table] ?? []).filter((r) => !decodeURIComponent(q).includes(`endpoint=eq.${r.endpoint}`));
  },
}));

import { alertsOf, hasBell, markRead, pageOf, pushKeys, readDevice, saveDevice, sendAlert } from "@/lib/services/alerts";

const KEY = generateKeyPairSync("ec", { namedCurve: "prime256v1" }).privateKey.export({ format: "jwk" }) as { d: string; x: string; y: string };
const device = (endpoint = "https://fcm.googleapis.com/fcm/send/abc") => ({ endpoint, keys: { p256dh: randomBytes(65).toString("base64url"), auth: randomBytes(16).toString("base64url") } });
const row = (endpoint: string, sid = "") => ({ endpoint, email: "ata@mendeez.com", p256dh: "p", auth: "a", sid });

beforeEach(() => {
  Object.assign(h, { tables: {}, queries: [], sent: [], status: {}, down: "", off: "" });
  vi.stubEnv("ALERTS_PUSH_KEY", KEY.d);
});

describe("the key", () => {
  it("gives the public half of ALERTS_PUSH_KEY", () => {
    const want = Buffer.concat([Buffer.from([4]), Buffer.from(KEY.x, "base64url"), Buffer.from(KEY.y, "base64url")]).toString("base64url");
    expect(pushKeys()).toEqual({ publicKey: want, privateKey: KEY.d });
  });
  it.each([undefined, "", "short", "A".repeat(43)])("is off when the setting is %s", (raw) => {
    vi.stubEnv("ALERTS_PUSH_KEY", raw);
    expect(pushKeys()).toBeNull();
  });
});

describe("a device", () => {
  it.each(["https://fcm.googleapis.com/fcm/send/x", "https://web.push.apple.com/x", "https://updates.push.services.mozilla.com/wpush/v2/x", "https://db5p.notify.windows.com/w/?token=x"])("takes %s", (e) => {
    expect(readDevice(device(e))?.endpoint).toBe(e);
  });
  it.each(["http://fcm.googleapis.com/x", "https://localhost/x", "https://169.254.169.254/x", "https://fcm.googleapis.com.example.com/x", "https://examplepush.apple.com/x", "https://a@fcm.googleapis.com/x", "https://fcm.googleapis.com:8443/x", "nonsense"])("refuses %s", async (e) => {
    expect(readDevice(device(e))).toBeNull();
    expect(await saveDevice("ata@mendeez.com", "", device(e), "")).toBe(false);
    expect(h.tables.app_alert_devices).toBeUndefined();
  });
  it("refuses missing or wrong keys", () => {
    expect(readDevice(null)).toBeNull();
    expect(readDevice({ endpoint: device().endpoint })).toBeNull();
    expect(readDevice({ ...device(), keys: { p256dh: "x", auth: "y" } })).toBeNull();
  });
});

it("opens only pages of this app", () => {
  expect(["/hr?tab=changes", "/", undefined, "", "//evil.example", "/\\evil.example", "https://evil.example"].map(pageOf)).toEqual(["/hr?tab=changes", "/", "/", "/", "/", "/", "/"]);
});

it("the bell is for every active login", () => {
  expect(["ata@mendeez.com", "xsatta@gmail.com", "tech@example.com", "shop@example.com", "nobody@example.com"].map(hasBell)).toEqual([true, true, true, true, false]);
});

describe("sendAlert", () => {
  it("writes a row for each of Ata's logins and reaches every phone", async () => {
    h.tables.app_alert_devices = [row("one"), row("two")];
    expect(await sendAlert("Title", "Body", { priority: "high", url: "/access" })).toBe(2);
    expect(h.tables.app_alerts.map((r) => [r.email, r.title, r.url])).toEqual([["ata@mendeez.com", "Title", "/access"], ["xsatta@gmail.com", "Title", "/access"]]);
    expect(h.sent.map((s) => s.endpoint)).toEqual(["one", "two"]);
    expect(JSON.parse(h.sent[0].message)).toEqual({ title: "Title", body: "Body", url: "/access" });
    expect(h.sent[0].urgency).toBe("high");
  });
  it("a second try goes to the phones and not into the bell again", async () => {
    h.tables.app_alert_devices = [row("one")];
    expect(await sendAlert("T", "B", { again: true })).toBe(1);
    expect(h.tables.app_alerts).toBeUndefined();
  });
  it("sends nothing to a login that was turned off", async () => {
    h.off = "xsatta@gmail.com";
    await sendAlert("T", "B");
    expect(h.tables.app_alerts.map((r) => r.email)).toEqual(["ata@mendeez.com"]);
  });
  it("forgets a dead address and keeps one that only failed", async () => {
    h.tables.app_alert_devices = [row("gone"), row("busy"), row("fine")];
    h.status = { gone: 410, busy: 500 };
    expect(await sendAlert("T", "B")).toBe(1);
    expect(h.tables.app_alert_devices.map((d) => d.endpoint)).toEqual(["busy", "fine"]);
  });
  it("sends nothing to a device whose sign-in was ended", async () => {
    h.tables.app_alert_devices = [row("old", "s1"), row("new", "s2")];
    h.tables.login_sessions = [{ id: "s1" }];
    expect(await sendAlert("T", "B")).toBe(1);
    expect(h.sent.map((s) => s.endpoint)).toEqual(["new"]);
    expect(h.queries.find((q) => q.startsWith("login_sessions"))).toContain('id=in.("s1","s2")&signed_out_at=not.is.null');
  });
  it("still fills the bell without the key", async () => {
    vi.stubEnv("ALERTS_PUSH_KEY", "");
    h.tables.app_alert_devices = [row("one")];
    expect(await sendAlert("T", "B")).toBe(0);
    expect(h.tables.app_alerts).toHaveLength(2);
  });
  it("never throws, and is quiet before the migration", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    h.down = "app_alerts insert failed (404): PGRST205";
    expect(await sendAlert("T", "B")).toBe(0);
    expect(warn).not.toHaveBeenCalled();
    h.down = "fetch failed";
    expect(await sendAlert("T", "B")).toBe(0);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
  it("keeps a long message inside what a push can carry", async () => {
    h.tables.app_alert_devices = [row("one")];
    await sendAlert("ک".repeat(500), "ک".repeat(9000));
    expect(Buffer.byteLength(h.sent[0].message)).toBeLessThan(3900);
  });
});

describe("the bell", () => {
  it("says it is not set up before the migration, and fails loudly on anything else", async () => {
    h.down = "app_alerts read failed (404): PGRST205";
    expect(await alertsOf("ata@mendeez.com", "")).toEqual({ ready: false, alerts: [], unread: 0, key: "", devices: [] });
    h.down = "app_alerts read failed (500)";
    await expect(alertsOf("ata@mendeez.com", "")).rejects.toThrow("500");
  });
  it("reads and marks only the person's own alerts", async () => {
    await alertsOf("Ata@Mendeez.com", "s");
    await markRead("Ata@Mendeez.com", 7);
    expect(h.queries.every((q) => q.includes("email=eq.ata@mendeez.com"))).toBe(true);
    expect(h.queries.at(-1)).toContain("id=lte.7");
  });
});
