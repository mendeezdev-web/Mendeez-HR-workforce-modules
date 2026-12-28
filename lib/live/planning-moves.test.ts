import { describe, expect, it } from "vitest";
import { moveSheet } from "@/lib/live/planning-moves";
import type { MovesPack } from "@/lib/types";

const barcodes = (list: string[]) => {
  const rows = list.map((barcode, i) => ({ seq: i + 1, stage: "pull", barcode, units: 1, offer: "", fromCode: "00100010017" }));
  const [head, ...lines] = moveSheet({ rows, lines: rows.length, shops: [] } as unknown as MovesPack, false);
  return { codes: lines.map((line) => line[head.indexOf("Barcode")]), shops: lines.map((line) => line[head.indexOf("FromCode")]) };
};

describe("moveSheet", () => {
  it("writes barcodes without their leading zeros and leaves the rest alone", () => {
    const { codes, shops } = barcodes(["0025357", "25357", "1002500", "0A12", "000", ""]);
    expect(codes).toEqual(["25357", "25357", "1002500", "A12", "0", ""]);
    expect(shops[0]).toBe("00100010017");
  });
});
