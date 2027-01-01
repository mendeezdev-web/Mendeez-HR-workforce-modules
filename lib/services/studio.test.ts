import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { STUDIO_DRIFT_MAX } from "@/lib/constants";
import { cornerDrift, nearestAspect } from "@/lib/services/studio";

/** A plain studio wall with a figure in the middle. */
function shot(wall: string, clothes: string, width = 360, height = 640) {
  const figure = Buffer.from(`<svg width="${width}" height="${height}"><rect x="${width * 0.35}" y="${height * 0.1}" width="${width * 0.3}" height="${height * 0.85}" fill="${clothes}"/></svg>`);
  return sharp({ create: { width, height, channels: 3, background: wall } }).composite([{ input: figure }]).jpeg().toBuffer();
}

describe("cornerDrift", () => {
  it("is small when only the clothes changed, at any size", async () => {
    expect(await cornerDrift(await shot("#f0ecea", "#88aadd"), await shot("#f0ecea", "#665544", 768, 1365))).toBeLessThan(STUDIO_DRIFT_MAX);
  });
  it("is over the limit when the wall changed colour", async () => {
    expect(await cornerDrift(await shot("#f0ecea", "#88aadd"), await shot("#dcdcea", "#88aadd"))).toBeGreaterThan(STUDIO_DRIFT_MAX);
  });
  it("is null for another shape or a broken file, so nothing is repeated", async () => {
    expect(await cornerDrift(await shot("#fff", "#000"), await shot("#fff", "#000", 600, 600))).toBeNull();
    expect(await cornerDrift(await shot("#fff", "#000"), Buffer.from("not a picture"))).toBeNull();
  });
});

describe("nearestAspect", () => {
  it("picks the shape nearest to the reference", () => {
    expect(nearestAspect(720, 1280)).toBe("9:16");
    expect(nearestAspect(1067, 1600)).toBe("2:3");
    expect(nearestAspect(0, 0)).toBe("9:16");
  });
});
