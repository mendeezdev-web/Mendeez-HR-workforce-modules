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

import { MAX_ATTEMPTS, MAX_ATTEMPTS_PER_LOGIN, attempts } from "@/lib/constants";
import { allowAttempt, clearAttempts, limitsFor, lockedOut, SEND } from "./login-guard";

const VICTIM = "owner@example.com";

beforeEach(() => {
  attempts.clear();
  table.rows = [];
  table.down = false;
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

describe("sign-in limits", () => {
  it("locks the address that keeps guessing, not the person", async () => {
    for (let i = 0; i < MAX_ATTEMPTS; i++) expect(await allowAttempt(VICTIM, "9.9.9.9")).toBe(true);
    expect(await allowAttempt(VICTIM, "9.9.9.9")).toBe(false);
    expect(await lockedOut(VICTIM, "9.9.9.9")).toBe(true);
    // the real person, from their own address, can still sign in
    expect(await lockedOut(VICTIM, "1.1.1.1")).toBe(false);
    expect(await allowAttempt(VICTIM, "1.1.1.1")).toBe(true);
  });

  it("counts code requests apart from the attempts to use a code", async () => {
    for (let i = 0; i < MAX_ATTEMPTS; i++) expect(await allowAttempt(SEND + VICTIM, "9.9.9.9")).toBe(true);
    expect(await allowAttempt(SEND + VICTIM, "9.9.9.9")).toBe(false);
    expect(await allowAttempt(VICTIM, "9.9.9.9")).toBe(true);
    expect(limitsFor(SEND + VICTIM, "9.9.9.9").map((l) => l.key)).not.toContain("ip:9.9.9.9");
  });

  it("still stops one login being guessed from many addresses", async () => {
    for (let i = 0; i < MAX_ATTEMPTS_PER_LOGIN; i++) expect(await allowAttempt(VICTIM, `10.0.0.${i}`)).toBe(true);
    expect(await allowAttempt(VICTIM, "10.0.1.1")).toBe(false);
  });

  it("counts attempts made on another server", async () => {
    for (let i = 0; i < MAX_ATTEMPTS; i++) await allowAttempt(VICTIM, "9.9.9.9");
    attempts.clear(); // a different server: nothing in its memory, only the shared table
    expect(await lockedOut(VICTIM, "9.9.9.9")).toBe(true);
    expect(await allowAttempt(VICTIM, "9.9.9.9")).toBe(false);
  });

  it("forgets the login's failures after a successful sign-in, on every server", async () => {
    for (let i = 0; i < MAX_ATTEMPTS - 1; i++) await allowAttempt(VICTIM, "1.1.1.1");
    await clearAttempts(VICTIM, "1.1.1.1");
    attempts.clear();
    for (let i = 0; i < MAX_ATTEMPTS; i++) expect(await allowAttempt(VICTIM, "1.1.1.1")).toBe(true);
  });

  it("falls back to this server's own count when the shared table is missing", async () => {
    table.down = true;
    for (let i = 0; i < MAX_ATTEMPTS; i++) expect(await allowAttempt(VICTIM, "9.9.9.9")).toBe(true);
    expect(await allowAttempt(VICTIM, "9.9.9.9")).toBe(false);
    expect(await lockedOut(VICTIM, "1.1.1.1")).toBe(false);
  });

  it("works without a known address", () => {
    expect(limitsFor(" Owner@Example.com ", "").map((l) => l.key)).toEqual(["pair:owner@example.com|-", "id:owner@example.com"]);
  });
});
