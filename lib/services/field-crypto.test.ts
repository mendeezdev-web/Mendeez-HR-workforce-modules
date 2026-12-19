import { describe, expect, it } from "vitest";
import { fieldKeyConfigured, isSealed, openField, sealField } from "@/lib/services/field-crypto";

const KEY = "a".repeat(64);
const OTHER = "b".repeat(64);

describe("field encryption", () => {
  it("round-trips and hides the value", () => {
    const sealed = sealField("PK36SCBL0000001123456702", KEY);
    expect(isSealed(sealed)).toBe(true);
    expect(sealed).not.toContain("1123456702");
    expect(openField(sealed, KEY)).toBe("PK36SCBL0000001123456702");
  });
  it("uses a new nonce each time", () => {
    expect(sealField("1234", KEY)).not.toBe(sealField("1234", KEY));
  });
  it("passes plain values through, with or without a key", () => {
    expect(openField("0011223344", KEY)).toBe("0011223344");
    expect(sealField("0011223344", "")).toBe("0011223344");
    expect(sealField("", KEY)).toBe("");
  });
  it("does not seal twice", () => {
    const once = sealField("1234", KEY);
    expect(sealField(once, KEY)).toBe(once);
  });
  it("gives nothing back for a wrong key, no key or damage", () => {
    const sealed = sealField("1234", KEY);
    expect(openField(sealed, OTHER)).toBeNull();
    expect(openField(sealed, "")).toBeNull();
    expect(openField(sealed.slice(0, -3) + "AAA", KEY)).toBeNull();
  });
  it("accepts a base64 key and refuses a short one", () => {
    const b64 = Buffer.alloc(32, 7).toString("base64");
    expect(fieldKeyConfigured(b64)).toBe(true);
    expect(fieldKeyConfigured("abc")).toBe(false);
    expect(openField(sealField("9", b64), b64)).toBe("9");
  });
});
