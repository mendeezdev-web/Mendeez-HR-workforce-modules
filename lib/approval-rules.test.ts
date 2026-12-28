import { describe, expect, it } from "vitest";
import { mayCancel, mayDecide } from "@/lib/approval-rules";

describe("who decides a request", () => {
  it("lets the admins decide every type", () => {
    for (const t of ["foc", "po", "petty", "refund"]) expect(mayDecide(" Ata@Mendeez.com ", t)).toBe(true);
  });
  it("keeps each type to its own people", () => {
    expect(mayDecide("finance1@mendeez.com", "petty")).toBe(true);
    expect(mayDecide("finance1@mendeez.com", "po")).toBe(false);
    expect(mayDecide("production@mendeez.com", "refund")).toBe(true);
    expect(mayDecide("production@mendeez.com", "foc")).toBe(false);
  });
  it("refuses everyone else, an empty login and an unknown type", () => {
    for (const t of ["foc", "po", "petty", "refund", "toString"]) {
      expect(mayDecide("someone@example.com", t)).toBe(false);
      expect(mayDecide("", t)).toBe(false);
    }
  });
  it("lets only the raiser or an admin cancel", () => {
    expect(mayCancel("a@example.com", "A@example.com")).toBe(true);
    expect(mayCancel("b@example.com", "a@example.com")).toBe(false);
    expect(mayCancel("ata@mendeez.com", "a@example.com")).toBe(true);
    expect(mayCancel("", "")).toBe(false);
  });
});
