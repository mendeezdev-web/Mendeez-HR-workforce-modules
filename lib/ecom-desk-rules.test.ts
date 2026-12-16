import { describe, expect, it } from "vitest";
import { barcodeClashes, earlierOutcomes, outcomeStories } from "@/lib/ecom-desk-rules";
import type { OutcomeLogRow } from "@/lib/types";

const row = (id: number, order_ref: string, status: OutcomeLogRow["status"], at: string): OutcomeLogRow => ({ id, order_ref, status, at, by: "agent@example.com" });

describe("outcomeStories", () => {
  it("keeps every result of an order in the order it was saved, and counts the calls that did not get through", () => {
    const stories = outcomeStories([
      row(3, "MND-1", "confirmed", "2026-12-16 12:00"),
      row(1, "MND-1", "no_answer", "2026-12-16 10:00"),
      row(2, "MND-1", "call_back", "2026-12-16 11:00"),
      row(4, "MND-2", "fake", "2026-12-16 12:30"),
    ]);
    expect(stories["MND-1"].hist.map((h) => h.s)).toEqual(["no_answer", "call_back", "confirmed"]);
    expect(stories["MND-1"].tries).toBe(2);
    expect(stories["MND-2"]).toEqual({ tries: 0, hist: [{ s: "fake", at: "2026-12-16 12:30", by: "agent@example.com" }] });
  });

  it("keeps only the newest twelve results but still counts every try", () => {
    const rows = Array.from({ length: 15 }, (_, i) => row(i + 1, "MND-1", "no_answer", `2026-12-${String(i + 1).padStart(2, "0")} 10:00`));
    const story = outcomeStories(rows)["MND-1"];
    expect(story.hist).toHaveLength(12);
    expect(story.hist[0].at).toBe("2026-12-04 10:00");
    expect(story.tries).toBe(15);
  });
});

describe("earlierOutcomes", () => {
  it("lists what came before the current result", () => {
    const story = outcomeStories([row(1, "MND-1", "no_answer", "2026-12-16 10:00"), row(2, "MND-1", "confirmed", "2026-12-16 12:00")])["MND-1"];
    expect(earlierOutcomes(story)).toEqual(["2026-12-16 10:00 no answer · agent"]);
  });

  it("is empty for an order with one result or none", () => {
    expect(earlierOutcomes(undefined)).toEqual([]);
    expect(earlierOutcomes(outcomeStories([row(1, "MND-1", "confirmed", "2026-12-16 12:00")])["MND-1"])).toEqual([]);
  });
});

describe("barcodeClashes", () => {
  const mine = "gid://shopify/Product/1";

  it("passes a product whose barcodes are only its own", () => {
    expect(barcodeClashes(mine, ["111", "222"], [{ barcode: "111", productId: mine, title: "Polo", status: "ACTIVE" }])).toEqual([]);
  });

  it("names the other product that carries the same barcode, once", () => {
    const other = { barcode: "111", productId: "gid://shopify/Product/2", title: "Old Polo", status: "DRAFT" };
    expect(barcodeClashes(mine, ["111", "222"], [other, other])).toEqual(['Barcode 111 is also on "Old Polo" (draft)']);
  });

  it("flags a barcode used on two sizes of the same product", () => {
    expect(barcodeClashes(mine, ["111", "111"], [])).toEqual(["Barcode 111 is on more than one size of this product"]);
  });

  it("ignores a found variant whose barcode is not one of this product's", () => {
    expect(barcodeClashes(mine, ["111"], [{ barcode: "1110", productId: "gid://shopify/Product/2", title: "Other", status: "ACTIVE" }])).toEqual([]);
  });
});
