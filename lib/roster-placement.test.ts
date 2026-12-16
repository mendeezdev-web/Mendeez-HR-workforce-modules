import { describe, expect, it } from "vitest";
import { placeRoster } from "./roster-placement";

const stores = [
  { code: "OCEAN", name: "Ocean Mall", target: 3_800_000, staff: [{ code: "0228", name: "Daniyal Ahmed", t100: 1_266_666 }, { code: "0197", name: "Ayaan Ahmed", t100: 1_266_666 }, { code: "0155", name: "Dua", t100: 1_266_668 }] },
  { code: "DHA", name: "DHA Cricket Stadium", target: 2_050_000, staff: [{ code: "0213", name: "Muqadas", t100: 1_025_000 }, { code: "0173", name: "Babar Khadda", t100: 1_025_000 }] },
];

describe("placeRoster", () => {
  it("moves a person to the shop the roster lists and splits each target equally", () => {
    const placed = placeRoster(stores, {
      OCEAN: { manager: "0265", staff: ["0228", "0197", "0155", "0213"] },
      DHA: { manager: "0261", staff: ["0240", "0173"] },
    });
    expect(placed[0].staff).toEqual([
      { code: "0228", name: "Daniyal Ahmed", t100: 950_000 },
      { code: "0197", name: "Ayaan Ahmed", t100: 950_000 },
      { code: "0155", name: "Dua", t100: 950_000 },
      { code: "0213", name: "Muqadas", t100: 950_000 },
    ]);
    expect(placed[1].staff).toEqual([
      { code: "0240", name: "", t100: 1_025_000 },
      { code: "0173", name: "Babar Khadda", t100: 1_025_000 },
    ]);
  });

  it("never counts the starred manager as a seller", () => {
    const placed = placeRoster(stores, { OCEAN: { manager: "0228", staff: ["0228", "0197"] } });
    expect(placed[0].staff?.map((p) => p.code)).toEqual(["0197"]);
    expect(placed[0].staff?.[0].t100).toBe(3_800_000);
  });

  it("keeps the targets staff when there is no roster or the shop is not on it", () => {
    expect(placeRoster(stores, null)).toBe(stores);
    expect(placeRoster(stores, { OCEAN: { staff: ["0228"] } })[1]).toBe(stores[1]);
  });
});
