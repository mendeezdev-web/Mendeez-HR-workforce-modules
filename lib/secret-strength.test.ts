import { describe, expect, it } from "vitest";
import { weakSecretReason } from "@/lib/config";

describe("weakSecretReason", () => {
  it("passes a long random secret", () => {
    expect(weakSecretReason("k9Vq2xTz8LmP4wRb7YdN1sHc6JfE3uGa5XoB0iQe")).toBe("");
  });
  it("names what is wrong with a missing, short, placeholder or repetitive secret", () => {
    expect(weakSecretReason("")).toMatch(/not set/);
    expect(weakSecretReason("abc123xyz")).toMatch(/only 9 characters/);
    expect(weakSecretReason("change-me-change-me-change-me-change-me")).toMatch(/placeholder/);
    expect(weakSecretReason("a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1")).toMatch(/few different/);
  });
  it("takes a shorter limit for a notice topic", () => {
    expect(weakSecretReason("mendeez-ceo-4f8c2a91d7e0b365", 20)).toBe("");
    expect(weakSecretReason("ceo", 20)).toMatch(/only 3/);
  });
});
