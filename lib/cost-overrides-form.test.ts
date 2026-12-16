import { describe, expect, it } from "vitest";
import type { CostDoc } from "@/lib/types";
import { changedRows, normaliseBarcode, parseRupees, readCostRow } from "@/lib/cost-overrides-form";

describe("normaliseBarcode", () => {
  it("accepts digits only, 1 to 20 of them", () => {
    expect(normaliseBarcode(" 0020982 ")).toBe("0020982");
    expect(normaliseBarcode("12a")).toBeNull();
    expect(normaliseBarcode("")).toBeNull();
    expect(normaliseBarcode("1".repeat(21))).toBeNull();
  });
});

describe("parseRupees", () => {
  it("reads whole rupees, blank as null, and refuses decimals or text", () => {
    expect(parseRupees("850")).toBe(850);
    expect(parseRupees("")).toBeNull();
    expect(parseRupees("12.5")).toBe("invalid");
    expect(parseRupees("-3")).toBe("invalid");
  });
});

describe("readCostRow", () => {
  it("needs a cost; retail may be blank", () => {
    expect(readCostRow({ barcode: "0020982", cost: "400", retail: "" })).toEqual({ ok: true, value: { barcode: "0020982", cost: 400, retail: null } });
    expect(readCostRow({ barcode: "0020982", cost: "", retail: "900" })).toEqual({ ok: false, error: "cost:0020982" });
  });
  it("refuses a bad retail price and a bad barcode", () => {
    expect(readCostRow({ barcode: "0020982", cost: "400", retail: "x" })).toEqual({ ok: false, error: "retail:0020982" });
    expect(readCostRow({ barcode: "abc", cost: "400", retail: "" })).toEqual({ ok: false, error: "barcode" });
  });
});

describe("changedRows", () => {
  const stored = new Map<string, { doc: CostDoc; version: number }>([
    ["0020982", { doc: { barcode: "0020982", cost: 400, retail: 900 }, version: 3 }],
    ["0000002", { doc: { barcode: "0000002", cost: 250, retail: null }, version: 1 }],
  ]);

  it("returns only the rows whose cost or retail changed", () => {
    const r = changedRows(
      [
        { barcode: "0020982", version: 3, cost: "400", retail: "900" },
        { barcode: "0000002", version: 1, cost: "260", retail: "" },
      ],
      stored,
    );
    expect(r.changes).toEqual([{ barcode: "0000002", version: 1, value: { barcode: "0000002", cost: 260, retail: null } }]);
  });

  it("stops with the first bad row and changes nothing", () => {
    const r = changedRows([{ barcode: "0020982", version: 3, cost: "", retail: "" }], stored);
    expect(r).toEqual({ changes: [], error: "cost:0020982" });
  });

  it("refuses a row that is no longer in the list", () => {
    const r = changedRows([{ barcode: "9999999", version: 1, cost: "10", retail: "" }], stored);
    expect(r).toEqual({ changes: [], error: "missing:9999999" });
  });
});
