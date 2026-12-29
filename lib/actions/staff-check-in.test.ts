import { beforeEach, describe, expect, it, vi } from "vitest";
import type { StaffPasskey } from "@/lib/types";

// Checking in through the real actions: the person's own place only, one approved phone, what is flagged; and that none
// of it touches the keys the highest logins sign in with. The phone's signature itself is the library's work, faked here.

const h = vi.hoisted(() => ({
  me: "",
  store: new Map<string, { value: unknown; updated_at: string }>(),
  jar: new Map<string, string>(),
  ip: "39.50.1.1",
  rows: [] as Record<string, unknown>[],
  /** the staff_attendance table before 0028 is run */
  old: false,
  asked: [] as string[][],
}));
const DbError = vi.hoisted(() => class extends Error {});

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`to ${url}`);
  },
}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "dash.example.com", "x-forwarded-for": h.ip, "user-agent": "test" }),
  cookies: async () => ({
    get: (k: string) => (h.jar.has(k) ? { value: h.jar.get(k) } : undefined),
    set: (k: string, v: string) => void h.jar.set(k, v),
    delete: (k: string) => void h.jar.delete(k),
  }),
}));
vi.mock("@/lib/session", () => ({ requireUser: async () => h.me }));
const role = (email: string, r: string, shop: string | null = null) => ({ email, full_name: email.split("@")[0], role: r, shop_code: shop, active: true });
const A = "00100010001";
const B = "00100010002";
vi.mock("@/lib/access-store", () => ({
  usersSnapshot: () => [
    role("ali@example.com", "outlet", "00100010001"), role("sara@example.com", "outlet", "00100010001"), role("office@example.com", "staff"),
    role("hr@example.com", "hr"), role("tech@example.com", "techmaster"), role("finance@example.com", "finance"),
    role("systems@mendeez.com", "head_read"), role("reader@example.com", "head_read"), role("ata@mendeez.com", "manager"),
  ],
  refreshAccess: async () => {},
  isSignInAllowed: () => true,
  saveUser: async () => {},
}));
vi.mock("@/lib/cron/notify", () => ({ notify: async () => true }));
vi.mock("@/lib/services/access-log", () => ({ logAccessChange: async () => {}, logPasswordReset: async () => {} }));
vi.mock("@/lib/api/db", () => ({
  DbError,
  eq: (v: string) => `eq.${encodeURIComponent(v)}`,
  dbSelect: async (table: string, q: string) => {
    if (table !== "staff_attendance") return [{ id: "00100010001", doc: { lat: 24.8, lng: 67.03 } }, { id: "00100010002", doc: { lat: 24.9, lng: 67.03 } }];
    if (h.old && /flags|device/.test(q)) throw new DbError("(400) column staff_attendance.device does not exist");
    const want = [...new URLSearchParams(q)].filter(([k]) => ["email", "device"].includes(k));
    return h.rows.filter((r) => want.every(([k, v]) => (v.startsWith("neq.") ? r[k] !== v.slice(4) : r[k] === v.slice(3)))).sort((a, b) => String(b.at).localeCompare(String(a.at)));
  },
  dbInsert: async (_t: string, rows: Record<string, unknown>[]) => {
    if (h.old && "flags" in rows[0]) throw new DbError("(400) PGRST204 Could not find the 'device' column");
    h.rows.push(...rows.map((r) => ({ at: new Date().toISOString(), ...r })));
    return rows;
  },
}));
vi.mock("@/lib/live/app-config", () => {
  let n = 0;
  return {
    readAppConfig: async (key: string) => structuredClone(h.store.get(key)?.value ?? null),
    readAppConfigRow: async (key: string) => structuredClone(h.store.get(key) ?? null),
    writeAppConfigIf: async (key: string, value: unknown, _by: string, seen: string | null) => {
      if ((h.store.get(key)?.updated_at ?? null) !== seen) return false;
      h.store.set(key, { value: structuredClone(value), updated_at: String(++n) });
      return true;
    },
    supabaseBase: () => "",
    supabaseRequest: async () => new Response("[]"),
    supabaseServiceAuth: () => ({}),
  };
});
vi.mock("@simplewebauthn/server", () => ({
  generateAuthenticationOptions: async (o: { allowCredentials: { id: string }[] }) => (h.asked.push(o.allowCredentials.map((c) => c.id)), { challenge: "c", ...o }),
  generateRegistrationOptions: async (o: object) => ({ challenge: "c", ...o }),
  verifyAuthenticationResponse: async () => ({ verified: true, authenticationInfo: { newCounter: 1 } }),
  verifyRegistrationResponse: async ({ response }: { response: { id: string } }) => ({ verified: true, registrationInfo: { credential: { id: response.id, publicKey: new Uint8Array([1]), counter: 0 } } }),
}));

vi.stubEnv("AUTH_SECRET", "a-long-enough-secret-for-the-tests-only-0123456789");
const act = await import("@/lib/actions/staff");
const keys = await import("@/lib/services/staff-passkeys");
const { ATTENDANCE_PLACES_KEY, DEVICE_COOKIE, STAFF_LOGINS_KEY, STAFF_PASSKEYS_KEY } = await import("@/lib/constants");

const OWNER = "xsatta@gmail.com";
const key = (id: string, checkin?: StaffPasskey["checkin"], device_id = ""): StaffPasskey => ({ id, publicKey: "AQ", counter: 0, device: id, added_at: "2026-12-01", checkin, device_id });
const phones = (doc: Record<string, StaffPasskey[]>) => h.store.set(STAFF_PASSKEYS_KEY, { value: doc, updated_at: "seed" });
const states = (email: string) => ((h.store.get(STAFF_PASSKEYS_KEY)?.value as Record<string, StaffPasskey[]>)[email] || []).map((k) => `${k.id}:${k.checkin}`);
const AT_A = { lat: 24.8, lng: 67.03, acc: 20 };
const AT_B = { lat: 24.9, lng: 67.03, acc: 20 };

/** A whole check-in as the phone does it: ask for the options, then send the answer signed by `id`. */
async function mark(me: string, id: string, at: { lat: number; lng: number; acc: number } = AT_A, kind: "in" | "out" = "in") {
  h.me = me;
  const o = await act.attendanceOptionsAction();
  if (!o.ok) return o;
  return act.attendanceMarkAction({ kind, response: { id } as never, ...at });
}
async function form(me: string, fn: (fd: FormData) => Promise<unknown>, fields: Record<string, string>) {
  h.me = me;
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fn(fd).then(() => "returned", (e: Error) => e.message);
}
const decide = (me: string, email: string, id: string, decision = "approve") => form(me, act.decidePhoneAction, { email, id, decision });

beforeEach(() => {
  h.store.clear();
  h.jar.clear();
  h.rows.length = 0;
  h.asked.length = 0;
  h.old = false;
  h.ip = "39.50.1.1";
  vi.stubEnv("LOGIN_EMAIL", OWNER);
  phones({ "ali@example.com": [key("a1", "ok")], "sara@example.com": [key("s1", "ok")], "office@example.com": [key("o1", "ok")] });
});

describe("only at the person's own place", () => {
  it("their own shop is accepted, another shop with a pin is not", async () => {
    const wrong = await mark("ali@example.com", "a1", AT_B);
    expect(wrong).toMatchObject({ ok: false });
    expect(wrong).toHaveProperty("message", expect.stringContaining("your own place"));
    expect(h.rows).toEqual([]);
    expect(await mark("ali@example.com", "a1")).toMatchObject({ ok: true });
    expect(h.rows).toMatchObject([{ email: "ali@example.com", kind: "in", place: A }]);
  });

  it("no place set: no check-in anywhere; HR sets an office, and then only that office counts", async () => {
    h.store.set(ATTENDANCE_PLACES_KEY, { value: { offices: [{ id: "office-1", name: "Head office", lat: 24.85, lng: 67.03, radius: 150 }] }, updated_at: "seed" });
    const at = { lat: 24.85, lng: 67.03, acc: 20 };
    expect(await mark("office@example.com", "o1", at)).toHaveProperty("message", expect.stringContaining("not set yet"));
    expect(await form("hr@example.com", act.setPlaceAction, { email: "office@example.com", place: "nowhere" })).toContain("e=place");
    expect(await form("hr@example.com", act.setPlaceAction, { email: "office@example.com", place: "office-1" })).toContain("ok=place");
    expect(await mark("office@example.com", "o1", AT_A)).toMatchObject({ ok: false });
    expect(await mark("office@example.com", "o1", at)).toMatchObject({ ok: true });
  });

  it("moved during the day: they check out where they came in, and check in only at the new place", async () => {
    expect(await mark("ali@example.com", "a1")).toMatchObject({ ok: true });
    h.store.set(STAFF_LOGINS_KEY, { value: { "ali@example.com": { mobile: "", employee_id: "", place: B } }, updated_at: "seed" });
    h.rows[0].at = new Date(Date.now() - 4 * 3_600_000).toISOString();
    expect(await mark("ali@example.com", "a1", AT_A, "out")).toMatchObject({ ok: true });
    h.rows[1].at = new Date(Date.now() - 3 * 3_600_000).toISOString();
    expect(await mark("ali@example.com", "a1", AT_A)).toMatchObject({ ok: false });
    expect(await mark("ali@example.com", "a1", AT_B)).toMatchObject({ ok: true });
  });

  it("nobody sets their own place, and only the people who may change HR figures set one", async () => {
    expect(await form("hr@example.com", act.setPlaceAction, { email: "hr@example.com", place: A })).toContain("e=place-own");
    for (const me of ["finance@example.com", "systems@mendeez.com", "ata@mendeez.com", "ali@example.com"])
      expect(await form(me, act.setPlaceAction, { email: "office@example.com", place: A }), me).not.toContain("ok=");
    expect(h.store.has(STAFF_LOGINS_KEY)).toBe(false);
  });
});

describe("one approved phone per person", () => {
  it("a phone nobody approved does not check in: the first one waits, and an unapproved second one is refused", async () => {
    phones({ "ali@example.com": [key("a1", "waiting")] });
    expect(await mark("ali@example.com", "a1")).toHaveProperty("message", expect.stringContaining("waiting for HR"));
    // the answer sent straight to the action, without asking for the options first
    h.me = "ali@example.com";
    expect(await act.attendanceMarkAction({ kind: "in", response: { id: "a1" } as never, ...AT_A })).toMatchObject({ ok: false });
    phones({ "ali@example.com": [key("a1", "ok"), key("a2", "waiting")] });
    expect(await mark("ali@example.com", "a2")).toHaveProperty("message", expect.stringContaining("not the phone HR approved"));
    expect(h.asked.at(-1)).toEqual(["a1"]);
    expect(h.rows).toEqual([]);
    expect(await mark("ali@example.com", "a1")).toMatchObject({ ok: true });
  });

  it("two or three phones from before the rule: none checks in until one is picked; nothing is deleted", async () => {
    phones({ "ali@example.com": [key("a1"), key("a2"), key("a3")] });
    for (const id of ["a1", "a2", "a3"]) expect(await mark("ali@example.com", id)).toHaveProperty("message", expect.stringContaining("more than one phone"));
    expect(await decide("hr@example.com", "ali@example.com", "a2")).toContain("ok=phone-ok");
    expect(states("ali@example.com")).toEqual(["a1:off", "a2:ok", "a3:off"]);
    expect(await mark("ali@example.com", "a1")).toMatchObject({ ok: false });
    expect(await mark("ali@example.com", "a2")).toMatchObject({ ok: true });
  });

  it("a new phone waits while the old one works, and takes over when it is approved", async () => {
    h.me = "ali@example.com";
    await act.passkeyAddOptionsAction();
    expect(await act.passkeyAddSaveAction({ id: "new" } as never, "Android phone")).toMatchObject({ ok: true });
    expect(states("ali@example.com")).toEqual(["a1:ok", "new:waiting"]);
    expect(await mark("ali@example.com", "a1")).toMatchObject({ ok: true });
    await decide("systems@mendeez.com", "ali@example.com", "new");
    expect(states("ali@example.com")).toEqual(["a1:off", "new:ok"]);
  });

  it("HR, the systems coordinator and Ata approve; nobody else does, and nobody approves their own", async () => {
    const all = { "ali@example.com": [key("a1", "waiting")], "hr@example.com": [key("h1", "waiting")], "systems@mendeez.com": [key("y1", "waiting")], "ata@mendeez.com": [key("t1", "waiting")] };
    phones(all);
    for (const me of ["tech@example.com", "finance@example.com", "reader@example.com", "ali@example.com"]) expect(await decide(me, "ali@example.com", "a1"), me).not.toContain("ok=");
    for (const [me, id] of [["hr@example.com", "h1"], ["systems@mendeez.com", "y1"], ["ata@mendeez.com", "t1"], [OWNER, "t1"]]) expect(await decide(me, me === OWNER ? "ata@mendeez.com" : me, id), me).toContain("e=phone-own");
    expect(Object.keys(all).flatMap(states)).toEqual(["a1:waiting", "h1:waiting", "y1:waiting", "t1:waiting"]);
    for (const me of ["hr@example.com", "systems@mendeez.com", "ata@mendeez.com"]) {
      phones(all);
      expect(await decide(me, "ali@example.com", "a1"), me).toContain("ok=phone-ok");
    }
  });
});

describe("the keys the highest logins sign in with", () => {
  const signIn = async (email: string, id: string) => {
    const o = await keys.authenticationOptions(email, "login");
    return { asked: o.allowCredentials!.map((c) => c.id), ok: await keys.verifyAuthentication(email, { id } as never, "login") };
  };

  it("work for signing in whatever their check-in state: waiting, turned off, or from before the rule", async () => {
    for (const email of [OWNER, "tech@example.com"]) {
      phones({ [email]: [key("k1", "waiting"), key("k2", "off"), key("k3")] });
      expect(keys.signsInWithKeys(email), email).toBe(true);
      expect(await keys.passkeysOf(email)).toHaveLength(3);
      for (const id of ["k1", "k2", "k3"]) expect(await signIn(email, id), `${email} ${id}`).toEqual({ asked: ["k1", "k2", "k3"], ok: true });
    }
  });

  it("a new key signs in at once, before anybody approves it", async () => {
    phones({ [OWNER]: [key("k1")] });
    h.me = OWNER;
    await act.passkeyAddOptionsAction();
    expect(await act.passkeyAddSaveAction({ id: "k2" } as never, "Laptop")).toMatchObject({ ok: true });
    expect((await signIn(OWNER, "k2")).ok).toBe(true);
  });

  it("approving, turning off or adding a phone never removes one of them", async () => {
    phones({ [OWNER]: [key("k1"), key("k2"), key("k3")] });
    expect(await decide("hr@example.com", OWNER, "k1")).toContain("ok=phone-ok");
    expect(await decide("hr@example.com", OWNER, "k1", "off")).toContain("ok=phone-off");
    expect(states(OWNER)).toEqual(["k1:off", "k2:off", "k3:off"]);
    h.me = OWNER;
    expect(await act.passkeyAddOptionsAction()).toMatchObject({ ok: false });
    for (const id of ["k1", "k2", "k3"]) expect((await signIn(OWNER, id)).ok).toBe(true);
    // an ordinary person's old phone does make room
    phones({ "ali@example.com": [key("a1", "off"), key("a2", "off"), key("a3", "ok")] });
    h.me = "ali@example.com";
    await act.passkeyAddOptionsAction();
    await act.passkeyAddSaveAction({ id: "a4" } as never, "Phone");
    expect(states("ali@example.com")).toEqual(["a2:off", "a3:ok", "a4:waiting"]);
  });
});

describe("what HR is shown", () => {
  const flags = () => h.rows.map((r) => ((r.flags as { k: string }[]) || []).map((f) => f.k));

  it("one phone used by two people, and a new network; both still check in", async () => {
    await mark("ali@example.com", "a1");
    await mark("sara@example.com", "s1");
    expect(flags()).toEqual([[], ["shared"]]);
    expect(h.rows[1].flags).toEqual([{ k: "shared", note: "Same phone as ali" }]);
    h.ip = "110.93.1.1";
    h.jar.delete(DEVICE_COOKIE);
    await mark("ali@example.com", "a1", AT_A, "out");
    expect(flags()[2]).toEqual(["network"]);
  });

  it("a try far away just before: the jump is flagged, and where it was tried is not in the company's records", async () => {
    await mark("ali@example.com", "a1", AT_B);
    expect(JSON.stringify([...h.store.values(), ...h.rows])).not.toContain("24.9");
    expect(await mark("ali@example.com", "a1")).toMatchObject({ ok: true });
    expect(flags()).toEqual([["jump"]]);
  });

  it("before the SQL is run the check-in is still kept, without its flags", async () => {
    h.old = true;
    expect(await mark("ali@example.com", "a1", AT_B)).toMatchObject({ ok: false });
    expect(await mark("ali@example.com", "a1")).toMatchObject({ ok: true });
    expect(h.rows).toHaveLength(1);
    expect(h.rows[0]).not.toHaveProperty("flags");
  });
});
