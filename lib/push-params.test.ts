import { describe, expect, it } from "vitest";
import { entriesOf, parsePush } from "@/lib/push-params";

describe("parsePush", () => {
  it("reads shop numbers, ticked pools, tolerance, note and the expected total", () => {
    const out = parsePush([
      ["r_00100010023", "100"],
      ["r_00100010003", ""],
      ["r_00100010002", "0"],
      ["pool", "rn"],
      ["pool", "b5"],
      ["pool", "nonsense"],
      ["tol", "0.15"],
      ["note", "Eid push"],
      ["expect", "412"],
    ]);
    expect(out.requests).toEqual({ "00100010023": 100 });
    expect(out.pools).toEqual({ rn: true, b5: true, b3: false, sale: false, b2g1: false });
    expect(out.tol).toBe(0.15);
    expect(out.note).toBe("Eid push");
    expect(out.expect).toBe(412);
  });

  it("falls back to a 10% tolerance and no pools when the fields are missing", () => {
    const out = parsePush([]);
    expect(out.tol).toBe(0.1);
    expect(Object.values(out.pools).some(Boolean)).toBe(false);
    expect(out.expect).toBeNull();
  });
});

describe("entriesOf", () => {
  it("expands a repeated field into one entry per value", () => {
    expect(entriesOf({ pool: ["rn", "b5"], tol: "0.1", build: undefined })).toEqual([
      ["pool", "rn"],
      ["pool", "b5"],
      ["tol", "0.1"],
    ]);
  });
});
