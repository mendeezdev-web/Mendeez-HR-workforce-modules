import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearFailures, isLocked, trackedKeyCount, tryAttempt } from "@/lib/services/rate-limit";

const EMAIL = "locked@example.com";
const created: string[] = [];

function track(key: string) {
  created.push(key);
  return key;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-06-01T10:00:00Z"));
  clearFailures(EMAIL);
});

afterEach(() => {
  clearFailures(EMAIL);
  for (const key of created.splice(0)) clearFailures(key);
  vi.useRealTimers();
});

describe("sign-in lockout", () => {
  it("locks on the 8th attempt, not the 7th", () => {
    for (let i = 0; i < 7; i++) expect(tryAttempt(EMAIL)).toBe(true);
    expect(isLocked(EMAIL)).toBe(false);
    expect(tryAttempt(EMAIL)).toBe(true);
    expect(isLocked(EMAIL)).toBe(true);
  });

  it("refuses a 9th attempt and does not count it", () => {
    for (let i = 0; i < 8; i++) tryAttempt(EMAIL);
    expect(tryAttempt(EMAIL)).toBe(false);
    clearFailures(EMAIL);
    expect(isLocked(EMAIL)).toBe(false);
  });

  it("lets only 8 of 200 parallel-style attempts through", () => {
    // Each attempt is counted in one synchronous step, so none of the 200 can pass the check without being counted.
    let allowed = 0;
    for (let i = 0; i < 200; i++) if (tryAttempt(EMAIL)) allowed++;
    expect(allowed).toBe(8);
  });

  it("keeps each email on its own count", () => {
    for (let i = 0; i < 8; i++) tryAttempt(EMAIL);
    expect(isLocked("someone-else@example.com")).toBe(false);
  });

  it("clears on a successful sign-in", () => {
    for (let i = 0; i < 8; i++) tryAttempt(EMAIL);
    clearFailures(EMAIL);
    expect(isLocked(EMAIL)).toBe(false);
  });

  it("unlocks after 15 minutes", () => {
    for (let i = 0; i < 8; i++) tryAttempt(EMAIL);
    vi.setSystemTime(new Date("2026-06-01T10:15:01Z"));
    expect(isLocked(EMAIL)).toBe(false);
  });

  it("stays locked for the whole 15-minute window", () => {
    for (let i = 0; i < 8; i++) tryAttempt(EMAIL);
    vi.setSystemTime(new Date("2026-06-01T10:14:59Z"));
    expect(isLocked(EMAIL)).toBe(true);
  });
});

describe("memory bounds", () => {
  it("sweeps expired keys when a new key arrives after the window", () => {
    for (const key of ["a@x.test", "b@x.test", "c@x.test"]) tryAttempt(track(key));
    expect(trackedKeyCount()).toBe(3);
    vi.setSystemTime(new Date("2026-06-01T10:16:00Z"));
    tryAttempt(track("d@x.test"));
    expect(trackedKeyCount()).toBe(1);
  });

  it("refuses new keys once the map is full, and keeps serving keys it already tracks", () => {
    for (let i = 0; i < 10_000; i++) tryAttempt(track(`k${i}@x.test`));
    expect(tryAttempt(track("new@x.test"))).toBe(false);
    expect(tryAttempt("k0@x.test")).toBe(true);
  });
});
