import { describe, expect, it } from "vitest";
import type { ProjectionDoc } from "@/lib/types";
import { fifteenthPush } from "./push";

const doc: ProjectionDoc = {
  stores: [
    { code: "A", name: "Dolmen Mall Clifton" },
    { code: "B", name: "Ocean Mall" },
    { code: "C", name: "Atrium Mall" },
    { code: "D", name: "Tariq Road" },
    { code: "E", name: "Malir" },
  ],
  proposal: {
    label: "January 2027",
    frozen: true,
    taken_on: "2026-12-15",
    tiers: {
      low: { network: 9_000_000, stores: {} },
      rec: { network: 10_000_000, stores: { A: 3_000_000, B: 2_500_000, C: 2_000_000, D: 1_200_000, E: 300_000 } },
      high: { network: 11_000_000, stores: {} },
    },
    already_approved: null,
  },
};

describe("fifteenthPush", () => {
  it("names the month and the three network tiers", () => {
    const msg = fifteenthPush(doc);
    expect(msg?.title).toBe("January 2027: pick a target tier");
    expect(msg?.body).toContain("Retail  Low Rs 9.00M · Rec Rs 10.00M · High Rs 11.00M");
  });
  it("lists the top four shops by the recommendation, with the mall words trimmed", () => {
    const msg = fifteenthPush(doc);
    expect(msg?.body).toContain("Top shops (Rec): Dolmen Rs 3.00M · Ocean Rs 2.50M · Atrium Rs 2.00M · Tariq Road Rs 1.20M");
    expect(msg?.body).not.toContain("Malir");
  });
  it("says whether the numbers are frozen", () => {
    expect(fifteenthPush(doc)?.body).toContain("Frozen 2026-12-15");
    const live = fifteenthPush({ ...doc, proposal: { ...doc.proposal!, frozen: false } });
    expect(live?.body).toContain("Live numbers");
  });
  it("adds the already-approved line when there is one", () => {
    const msg = fifteenthPush({
      ...doc,
      proposal: { ...doc.proposal!, already_approved: { retail_total: 5_000_000, by: "ceo" } },
    });
    expect(msg?.body).toContain("Already approved: retail Rs 5.00M by ceo");
  });
  it("sends nothing when there is no proposal", () => {
    expect(fifteenthPush({ stores: [], proposal: null })).toBeNull();
  });
});
