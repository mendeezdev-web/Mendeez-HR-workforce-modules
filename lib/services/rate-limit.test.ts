import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearFailures, isLocked, recordFailure } from "@/lib/services/rate-limit";

const EMAIL = "locked@example.com";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-06-01T10:00:00Z"));
  clearFailures(EMAIL);
});

afterEach(() => {
  clearFailures(EMAIL);
  vi.useRealTimers();
});

describe("sign-in lockout", () => {
  it("locks on the 8th wrong attempt, not the 7th", () => {
    for (let i = 0; i < 7; i++) recordFailure(EMAIL);
    expect(isLocked(EMAIL)).toBe(false);
    recordFailure(EMAIL);
    expect(isLocked(EMAIL)).toBe(true);
  });

  it("keeps each email on its own count", () => {
    for (let i = 0; i < 8; i++) recordFailure(EMAIL);
    expect(isLocked("someone-else@example.com")).toBe(false);
  });

  it("clears on a successful sign-in", () => {
    for (let i = 0; i < 8; i++) recordFailure(EMAIL);
    clearFailures(EMAIL);
    expect(isLocked(EMAIL)).toBe(false);
  });

  it("unlocks after 15 minutes", () => {
    for (let i = 0; i < 8; i++) recordFailure(EMAIL);
    vi.setSystemTime(new Date("2026-06-01T10:15:01Z"));
    expect(isLocked(EMAIL)).toBe(false);
  });

  it("stays locked for the whole 15-minute window", () => {
    for (let i = 0; i < 8; i++) recordFailure(EMAIL);
    vi.setSystemTime(new Date("2026-06-01T10:14:59Z"));
    expect(isLocked(EMAIL)).toBe(true);
  });
});
