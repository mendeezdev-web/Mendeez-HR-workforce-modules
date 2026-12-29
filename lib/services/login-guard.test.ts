import { beforeEach, describe, expect, it, vi } from "vitest";

// The shared table: rows of { key }. `down` makes every call fail, as when the table does not exist.
const table = vi.hoisted(() => ({ rows: [] as { key: string }[], down: false }));

vi.mock("@/lib/api/db", () => ({
  dbSelect: async (_t: string, query: string) => {
    if (table.down) throw new Error("relation does not exist");
    const keys = decodeURIComponent(/key=in\.\(([^)]*)\)/.exec(query)?.[1] ?? "").split(",").map((k) => k.replace(/^"|"$/g, ""));
    return table.rows.filter((r) => keys.includes(r.key));
  },
  dbInsert: async (_t: string, rows: { key: string }[]) => {
    if (table.down) throw new Error("relation does not exist");
    table.rows.push(...rows);
    return rows;
  },
  dbDelete: async (_t: string, filter: string) => {
    if (table.down) throw new Error("relation does not exist");
    const m = /key=in\.\(([^)]*)\)/.exec(filter);
    if (!m) return;
    const keys = decodeURIComponent(m[1]).split(",").map((k) => k.replace(/^"|"$/g, ""));
    table.rows = table.rows.filter((r) => !keys.includes(r.key));
  },
}));

import { MAX_ATTEMPTS, MAX_ATTEMPTS_PER_IP, MAX_ATTEMPTS_PER_LOGIN, MAX_SENDS, MAX_SENDS_PER_IP, MAX_SENDS_PER_LOGIN, attempts } from "@/lib/constants";
import { allowAttempt, clearAttempts, limitsFor, lockedOut } from "./login-guard";

const VICTIM = "owner@example.com";

beforeEach(() => {
  attempts.clear();
  table.rows = [];
  table.down = false;
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

describe("sign-in limits", () => {
  it("locks the address that keeps guessing, not the person", async () => {
    for (let i = 0; i < MAX_ATTEMPTS; i++) expect(await allowAttempt("email", VICTIM, "9.9.9.9")).toBe(true);
    expect(await allowAttempt("email", VICTIM, "9.9.9.9")).toBe(false);
    expect(await lockedOut("email", VICTIM, "9.9.9.9")).toBe(true);
    // the real person, from their own address, can still sign in
    expect(await lockedOut("email", VICTIM, "1.1.1.1")).toBe(false);
    expect(await allowAttempt("email", VICTIM, "1.1.1.1")).toBe(true);
  });

  it("still stops one login being guessed from many addresses", async () => {
    for (let i = 0; i < MAX_ATTEMPTS_PER_LOGIN; i++) expect(await allowAttempt("email", VICTIM, `10.0.0.${i}`)).toBe(true);
    expect(await allowAttempt("email", VICTIM, "10.0.1.1")).toBe(false);
  });

  it("counts attempts made on another server", async () => {
    for (let i = 0; i < MAX_ATTEMPTS; i++) await allowAttempt("email", VICTIM, "9.9.9.9");
    attempts.clear(); // a different server: nothing in its memory, only the shared table
    expect(await lockedOut("email", VICTIM, "9.9.9.9")).toBe(true);
    expect(await allowAttempt("email", VICTIM, "9.9.9.9")).toBe(false);
  });

  it("forgets the login's failures after a successful sign-in, on every server", async () => {
    for (let i = 0; i < MAX_ATTEMPTS - 1; i++) await allowAttempt("email", VICTIM, "1.1.1.1");
    await clearAttempts("email", VICTIM, "1.1.1.1");
    attempts.clear();
    for (let i = 0; i < MAX_ATTEMPTS; i++) expect(await allowAttempt("email", VICTIM, "1.1.1.1")).toBe(true);
  });

  it("falls back to this server's own count when the shared table is missing", async () => {
    table.down = true;
    for (let i = 0; i < MAX_ATTEMPTS; i++) expect(await allowAttempt("email", VICTIM, "9.9.9.9")).toBe(true);
    expect(await allowAttempt("email", VICTIM, "9.9.9.9")).toBe(false);
    expect(await lockedOut("email", VICTIM, "1.1.1.1")).toBe(false);
  });

  it("works without a known address", () => {
    expect(limitsFor("email", " Owner@Example.com ", "").map((l) => l.key)).toEqual(["pair:email:owner%40example.com|-", "id:email:owner%40example.com"]);
  });
});

describe("asking for a code", () => {
  it("is limited per person and address, per person, and per address", async () => {
    for (let i = 0; i < MAX_SENDS; i++) expect(await allowAttempt("send", VICTIM, "9.9.9.9")).toBe(true);
    expect(await allowAttempt("send", VICTIM, "9.9.9.9")).toBe(false);
    for (let i = MAX_SENDS; i < MAX_SENDS_PER_LOGIN; i++) expect(await allowAttempt("send", VICTIM, `10.0.0.${i}`)).toBe(true);
    expect(await allowAttempt("send", VICTIM, "10.0.1.1")).toBe(false);
    for (let i = 0; i < MAX_SENDS_PER_IP; i++) expect(await allowAttempt("send", `p${i}@example.com`, "8.8.8.8")).toBe(true);
    expect(await allowAttempt("send", "one-more@example.com", "8.8.8.8")).toBe(false);
  });

  it("does not use up the tries for typing the code", async () => {
    for (let i = 0; i < MAX_SENDS + 1; i++) await allowAttempt("send", VICTIM, "9.9.9.9");
    expect(await allowAttempt("email", VICTIM, "9.9.9.9")).toBe(true);
  });
});

describe("counters nobody can imitate", () => {
  const keys = (l: { key: string }[]) => l.map((x) => x.key);

  it("an email written like another counter does not reach the fingerprint step", async () => {
    // "key:owner@example.com" passes as an email address on the sign-in page
    for (let i = 0; i < MAX_ATTEMPTS_PER_LOGIN + 5; i++) await allowAttempt("email", `key:${VICTIM}`, `10.0.0.${i}`);
    expect(await lockedOut("key", VICTIM, "10.0.0.1")).toBe(false);
    expect(await allowAttempt("key", VICTIM, "10.0.0.1")).toBe(true);
  });

  it("no email comes out as another login's key, on any path", () => {
    const victim = new Set((["email", "mobile", "key", "send"] as const).flatMap((k) => keys(limitsFor(k, VICTIM, "1.1.1.1"))));
    const tricks = [`key:${VICTIM}`, `send:${VICTIM}`, `mobile:${VICTIM}`, `id:key:${VICTIM}`, `${VICTIM}|1.1.1.1`, `"${VICTIM}`, `${VICTIM}"`, `owner%40example.com`, `\\${VICTIM}`, `${VICTIM},x@y.z`];
    for (const id of tricks) for (const kind of ["email", "send"] as const) for (const key of keys(limitsFor(kind, id, "2.2.2.2"))) expect(victim.has(key), key).toBe(false);
  });

  it("a stranger on the same network cannot use up the fingerprint step's tries", async () => {
    for (let i = 0; i < MAX_ATTEMPTS_PER_IP + 5; i++) await allowAttempt("email", `p${i}@example.com`, "5.5.5.5");
    expect(await allowAttempt("email", VICTIM, "5.5.5.5")).toBe(false);
    expect(await allowAttempt("key", VICTIM, "5.5.5.5")).toBe(true);
  });
});
