import { describe, expect, it } from "vitest";
import { sqlText } from "@/lib/services/sql";

describe("sqlText", () => {
  it("wraps a value in single quotes", () => {
    expect(sqlText("00100010001")).toBe("'00100010001'");
  });

  it("doubles embedded apostrophes so the literal cannot end early", () => {
    expect(sqlText("O'Neil")).toBe("'O''Neil'");
  });

  it("keeps an injection attempt inside the literal", () => {
    expect(sqlText("x'; DROP TABLE SalesBI; --")).toBe("'x''; DROP TABLE SalesBI; --'");
  });
});
