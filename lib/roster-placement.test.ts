import { describe, expect, it } from "vitest";
import { splitTarget } from "./month-targets";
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
    }, "2026-12");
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

  it("gives the last seller the difference, so the shares add up to the shop target", () => {
    for (const [target, sellers, each, last] of [[3_200_000, 3, 1_066_667, 1_066_666], [2_800_000, 3, 933_333, 933_334], [6_100_000, 5, 1_220_000, 1_220_000], [1_100_000, 1, 1_100_000, 1_100_000]]) {
      const shares = splitTarget(target, sellers, "2027-01");
      expect(shares).toEqual([...Array(sellers - 1).fill(each), last]);
      expect(shares.reduce((a, b) => a + b, 0)).toBe(target);
    }
    // a month that is already paid keeps its own split
    expect(splitTarget(3_200_000, 3, "2026-12")).toEqual([1_066_667, 1_066_667, 1_066_667]);
    expect(splitTarget(3_200_000, 0, "2027-01")).toEqual([]);
    expect(splitTarget(0, 2, "2027-01")).toEqual([0, 0]);
    expect(placeRoster([{ code: "ATRIUM", name: "Atrium Mall", target: 3_200_000, staff: [{ code: "0227", name: "Abdul Rafay", t100: 0 }] }], { ATRIUM: { staff: ["0227", "0238", "0146"] } }, "2027-01")[0].staff?.map((p) => p.t100)).toEqual([1_066_667, 1_066_667, 1_066_666]);
  });

  it("never counts the starred manager as a seller", () => {
    const placed = placeRoster(stores, { OCEAN: { manager: "0228", staff: ["0228", "0197"] } }, "2026-12");
    expect(placed[0].staff?.map((p) => p.code)).toEqual(["0197"]);
    expect(placed[0].staff?.[0].t100).toBe(3_800_000);
  });

  it("keeps the targets staff when there is no roster or the shop is not on it", () => {
    expect(placeRoster(stores, null, "2026-12")).toBe(stores);
    expect(placeRoster(stores, { OCEAN: { staff: ["0228"] } }, "2026-12")[1]).toBe(stores[1]);
  });
});
