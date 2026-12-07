import { describe, expect, it } from "vitest";
import { billStatusError, canEditBill } from "./transport-rules";

const finance = { canPay: true, canDispute: true };
const warehouse = { canPay: false, canDispute: true };

describe("billStatusError", () => {
  it("lets finance verify a draft or a disputed bill", () => {
    expect(billStatusError("draft", "verified", "", finance)).toBeNull();
    expect(billStatusError("disputed", "verified", "", finance)).toBeNull();
  });

  it("stops the warehouse from verifying or paying", () => {
    expect(billStatusError("draft", "verified", "", warehouse)).toMatch(/Only finance can verify/);
    expect(billStatusError("verified", "paid", "", warehouse)).toMatch(/Only finance can mark/);
  });

  it("lets the warehouse dispute, but only with a note", () => {
    expect(billStatusError("draft", "disputed", "", warehouse)).toMatch(/Say what is disputed/);
    expect(billStatusError("draft", "disputed", "Lines 3 and 4 are duplicates", warehouse)).toBeNull();
  });

  it("marks paid only after verification", () => {
    expect(billStatusError("draft", "paid", "", finance)).toMatch(/Verify the bill before/);
    expect(billStatusError("verified", "paid", "", finance)).toBeNull();
  });

  it("locks a paid bill", () => {
    expect(billStatusError("paid", "verified", "", finance)).toMatch(/cannot change/);
    expect(billStatusError("paid", "disputed", "note", finance)).toMatch(/cannot change/);
  });

  it("refuses a repeat of the same status and an unknown status", () => {
    expect(billStatusError("verified", "verified", "", finance)).toMatch(/already verified/);
    expect(billStatusError("draft", "draft", "", finance)).toMatch(/Pick verified/);
  });
});

describe("canEditBill", () => {
  it("allows an edit of every bill except a paid one", () => {
    expect(canEditBill("draft")).toBe(true);
    expect(canEditBill("verified")).toBe(true);
    expect(canEditBill("disputed")).toBe(true);
    expect(canEditBill("paid")).toBe(false);
  });
});
