import { describe, expect, it } from "vitest";
import { bearerOf, tokenHash } from "@/lib/workforce/phone";
import { connectLink, fromApp } from "@/lib/workforce/phone-links";

describe("a phone's key", () => {
  const key = "a".repeat(43);
  it("is kept only as its hash", () => {
    expect(tokenHash(key)).toMatch(/^[0-9a-f]{64}$/);
    expect(tokenHash(key)).toBe(tokenHash(key));
    expect(tokenHash(key)).not.toBe(tokenHash(`${key}b`));
  });
  it("is read from a Bearer header and nothing else", () => {
    expect(bearerOf(`Bearer ${key}`)).toBe(key);
    expect(bearerOf(`bearer ${key}`)).toBe("");
    expect(bearerOf("Bearer short")).toBe("");
    expect(bearerOf(`Bearer ${key} extra`)).toBe("");
    expect(bearerOf(`Basic ${key}`)).toBe("");
    expect(bearerOf(null)).toBe("");
  });
  it("goes to the app in a link only the app opens", () => {
    expect(connectLink("k_-1", "Ali Raza")).toBe("mendeez://shift-location?token=k_-1&who=Ali%20Raza");
  });
  it("knows a page opened by the Android app", () => {
    expect(fromApp("android-app://com.mendeez.dashboard/")).toBe(true);
    expect(fromApp("android-app://com.other.app/")).toBe(false);
    expect(fromApp("https://dash.mendeez.com/")).toBe(false);
    expect(fromApp("")).toBe(false);
  });
});
