import { afterEach, describe, expect, it } from "vitest";
import { dueByFor, enabledFor, gpsFlag, haversine, profileFor, seededKeys, skipProblem, stationDef } from "./defs";

const STREET = "00100010002";   // Badar Commercial, a street shop with a washroom
const TARIQ = "00100010008";    // Tariq Road: no washroom
const KIOSK = "00100010009";    // Lucky One, a kiosk
const FRIDAY = "2026-12-04";
const MONDAY = "2026-11-30";

describe("seededKeys", () => {
  it("gives the same plan every time for the same shop and day", () => {
    expect(seededKeys(STREET, MONDAY)).toEqual(seededKeys(STREET, MONDAY));
  });

  it("starts with facade and window and closes with the optional maintenance pictures", () => {
    const keys = seededKeys(STREET, MONDAY);
    expect(keys.slice(0, 2)).toEqual(["facade", "window"]);
    expect(keys.slice(-5)).toEqual(["maintenance1", "maintenance2", "maintenance3", "maintenance4", "maintenance5"]);
  });

  it("puts the Friday station on Friday only", () => {
    expect(seededKeys(STREET, FRIDAY)).toContain("claim_box");
    expect(seededKeys(STREET, MONDAY)).not.toContain("claim_box");
  });

  it("leaves the washroom out for Tariq Road", () => {
    expect(seededKeys(TARIQ, MONDAY)).not.toContain("washroom");
    expect(seededKeys(STREET, MONDAY)).toContain("washroom");
  });

  it("uses the kiosk list for a kiosk", () => {
    const keys = seededKeys(KIOSK, MONDAY);
    expect(profileFor(KIOSK)).toBe("kiosk");
    expect(keys).not.toContain("washroom");
    expect(keys).not.toContain("vm_tables");
  });

  it("adds a station with an open defect to the plan", () => {
    expect(seededKeys(STREET, MONDAY, ["cctv"])).toContain("cctv");
  });
});

describe("stationDef", () => {
  it("uses the kiosk wording for the kiosk's own stations", () => {
    expect(stationDef("facade", "kiosk")?.label).toBe("Kiosk front & signboard");
    expect(stationDef("facade", "street")?.label).toBe("Facade & signboard");
  });

  it("returns null for an unknown station", () => {
    expect(stationDef("nope", "street")).toBeNull();
  });
});

describe("dueByFor", () => {
  it("is 2 pm on a weekday from 28 Dec 2026, 1 pm before that, and 5 pm on a Friday", () => {
    expect(dueByFor("2026-12-27")).toBe("13:00");
    expect(dueByFor("2026-12-28")).toBe("14:00");
    expect(dueByFor("2027-01-01")).toBe("17:00");
    expect(dueByFor(FRIDAY)).toBe("17:00");
    expect(dueByFor("not a date")).toBe("14:00");
  });
});

describe("gpsFlag", () => {
  it("flags distance against the two thresholds", () => {
    expect(gpsFlag(100, false)).toBe("ok");
    expect(gpsFlag(200, false)).toBe("grey");
    expect(gpsFlag(400, false)).toBe("far");
  });

  it("lets a far walk through when the pin is still provisional", () => {
    expect(gpsFlag(400, true)).toBe("far_provisional");
  });
});

describe("haversine", () => {
  it("gives about 111 km for one degree of latitude", () => {
    expect(Math.round(haversine(0, 0, 1, 0) / 1000)).toBe(111);
  });

  it("gives zero for the same point", () => {
    expect(haversine(24.8, 67.0, 24.8, 67.0)).toBe(0);
  });
});

describe("skipProblem", () => {
  const plan = ["facade", "washroom", "maintenance1"];

  it("refuses a station that is not in the plan", () => {
    expect(skipProblem("cctv", "broken", plan)).toMatch(/not in this walk/);
  });

  it("asks for a reason of at least three letters", () => {
    expect(skipProblem("facade", "no", plan)).toMatch(/Say why/);
  });

  it("needs a proper reason for the washroom", () => {
    expect(skipProblem("washroom", "locked", plan)).toMatch(/proper reason/);
    expect(skipProblem("washroom", "locked for cleaning", plan)).toBeNull();
  });

  it("accepts a clear reason for an ordinary station", () => {
    expect(skipProblem("facade", "shutters down", plan)).toBeNull();
  });
});

describe("enabledFor", () => {
  const original = process.env.PWALK_SHOPS;
  afterEach(() => {
    if (original === undefined) delete process.env.PWALK_SHOPS;
    else process.env.PWALK_SHOPS = original;
  });

  it("is on for every shop by default", () => {
    delete process.env.PWALK_SHOPS;
    expect(enabledFor(STREET)).toBe(true);
  });

  it("follows the list when one is set", () => {
    process.env.PWALK_SHOPS = KIOSK;
    expect(enabledFor(KIOSK)).toBe(true);
    expect(enabledFor(STREET)).toBe(false);
  });
});
