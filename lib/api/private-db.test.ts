import { describe, expect, it } from "vitest";
import { assertPrivateTable, PRIVATE_TABLES } from "./private-db";

describe("assertPrivateTable", () => {
  it("accepts each of the six private tables", () => {
    expect(PRIVATE_TABLES).toHaveLength(6);
    for (const t of PRIVATE_TABLES) expect(assertPrivateTable(t)).toBe(t);
  });

  it("refuses any other name, including SQL in a name", () => {
    expect(() => assertPrivateTable("app_users")).toThrow(/Not a private table/);
    expect(() => assertPrivateTable("treasury; drop table private.treasury")).toThrow(/Not a private table/);
    expect(() => assertPrivateTable("")).toThrow(/Not a private table/);
  });
});
