import { describe, expect, it } from "vitest";
import type { StockVariant } from "@/lib/types";
import { askedQty } from "./demand-rules";
import { readStockSelections, searchVariants, stockDemandDoc } from "./stock-request-rules";

const LAWN: StockVariant = {
  key: "LW-1|BLUE",
  d: "LW-1",
  col: "BLUE",
  nm: "Lawn Shirt",
  cat: "Lawn",
  bcs: ["0011001", "0011002"],
  sizes: { S: "0011001", M: "0011002" },
  loc: {},
};
const PERFUME: StockVariant = { key: "PER-15|MIX", d: "PER-15", col: "MIX", nm: "Maverick-24", cat: "Perfume", bcs: ["0013870"], sizes: { MIX: "0013870" }, loc: {} };
const NO_SIZE: StockVariant = { key: "X-9|RED", d: "X-9", col: "RED", nm: "Bag", cat: "Bags", bcs: ["0099001"], sizes: {}, loc: {} };
const ALL = [LAWN, PERFUME, NO_SIZE];
const RAISE = { shop: { code: "S1", name: "Main Road" }, by: { email: "o@example.com", name: "Outlet" }, at: "2026-12-04 15:00", note: "", priority: "normal" };

describe("searchVariants", () => {
  it("matches design, name, colour and category", () => {
    expect(searchVariants(ALL, "lw-1").rows).toEqual([LAWN]);
    expect(searchVariants(ALL, "maverick").rows).toEqual([PERFUME]);
    expect(searchVariants(ALL, "blue").rows).toEqual([LAWN]);
    expect(searchVariants(ALL, "perfume").rows).toEqual([PERFUME]);
  });
  it("matches the start of a barcode when the query is digits", () => {
    expect(searchVariants(ALL, "00110").rows).toEqual([LAWN]);
  });
  it("leaves out variants with no size, and empty queries", () => {
    expect(searchVariants(ALL, "bag").rows).toEqual([]);
    expect(searchVariants(ALL, "  ").rows).toEqual([]);
  });
  it("reports the total when the page is cut short", () => {
    const many = Array.from({ length: 5 }, (_, i) => ({ ...LAWN, key: `L${i}|B`, d: `L${i}` }));
    const r = searchVariants(many, "l", 2);
    expect(r.rows).toHaveLength(2);
    expect(r.total).toBe(5);
  });
});

describe("readStockSelections", () => {
  it("reads the sizes entered for each design and drops blanks and zeros", () => {
    const r = readStockSelections([
      ["key:0", "LW-1|BLUE"],
      ["q:0:S", "2"],
      ["q:0:M", ""],
      ["key:1", "PER-15|MIX"],
      ["q:1:MIX", "0"],
    ]);
    expect(r).toEqual({ ok: true, value: [{ key: "LW-1|BLUE", lines: [{ size: "S", qty: 2 }] }] });
  });
  it("refuses a quantity that is not a whole number from 0 to 999", () => {
    expect(readStockSelections([["key:0", "A"], ["q:0:S", "1.5"]])).toEqual({ ok: false, error: "stock-qty" });
    expect(readStockSelections([["key:0", "A"], ["q:0:S", "1000"]])).toEqual({ ok: false, error: "stock-qty" });
    expect(readStockSelections([["key:0", "A"], ["q:0:S", "-1"]])).toEqual({ ok: false, error: "stock-qty" });
  });
  it("needs at least one quantity, and at most 20 designs", () => {
    expect(readStockSelections([["key:0", "A"], ["q:0:S", ""]])).toEqual({ ok: false, error: "stock-none" });
    const many: [string, string][] = [];
    for (let i = 0; i < 21; i++) many.push([`key:${i}`, `D${i}|B`], [`q:${i}:S`, "1"]);
    expect(readStockSelections(many)).toEqual({ ok: false, error: "stock-max" });
  });
  it("keeps sizes that contain punctuation", () => {
    const r = readStockSelections([["key:0", "A"], ["q:0:28/30", "3"]]);
    expect(r.ok && r.value[0].lines).toEqual([{ size: "28/30", qty: 3 }]);
  });
});

describe("stockDemandDoc", () => {
  it("writes the items and size lines the way the existing stock requests are stored", () => {
    const r = stockDemandDoc([{ variant: LAWN, lines: [{ size: "S", qty: 2 }, { size: "M", qty: 1 }] }], RAISE);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const d = r.value;
    expect(d.kind).toBe("stock");
    expect(d.status).toBe("requested");
    expect(d.store_code).toBe("S1");
    const item = (d.items as { name: string; design: string; colour: string; barcode: string; lines: { bc: string; qty: number; size: string }[] }[])[0];
    expect(item.name).toBe("Lawn Shirt");
    expect(item.design).toBe("LW-1");
    expect(item.colour).toBe("BLUE");
    expect(item.barcode).toBe("0011001");
    expect(item.lines).toEqual([
      { bc: "0011001", qty: 2, size: "S" },
      { bc: "0011002", qty: 1, size: "M" },
    ]);
    expect(askedQty(d)).toBe(3);
  });
  it("refuses a size the design does not have", () => {
    expect(stockDemandDoc([{ variant: LAWN, lines: [{ size: "XL", qty: 1 }] }], RAISE)).toEqual({ ok: false, error: "stock-size" });
  });
  it("refuses an empty selection", () => {
    expect(stockDemandDoc([], RAISE)).toEqual({ ok: false, error: "stock-none" });
  });
});
