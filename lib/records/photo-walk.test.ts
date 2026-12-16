import { describe, expect, it } from "vitest";
import type { WalkDoc } from "@/lib/types";
import { MAX_RETAKES } from "@/lib/constants";
import { assertCanAttach, assertToday, outcomeFor, pktStamp, PhotoWalkError } from "./photo-walk";

function walk(over: Partial<WalkDoc> = {}): WalkDoc {
  return {
    id: "PW-00100010002-2026-12-04",
    role: "manager",
    store: "00100010002",
    store_name: "Badar",
    date: "2026-12-04",
    by: "a@x",
    by_name: "a",
    started_at: "2026-12-04 10:00:00",
    gps: { lat: null, lng: null, acc: null, dist_m: null, flag: "missing" },
    plan: ["facade", "window", "washroom"],
    stations: {},
    status: "open",
    ...over,
  };
}

function refused(fn: () => void): PhotoWalkError {
  try {
    fn();
  } catch (e) {
    if (e instanceof PhotoWalkError) return e;
    throw e;
  }
  throw new Error("expected a refusal");
}

describe("assertCanAttach", () => {
  it("accepts an open station in the plan", () => {
    expect(() => assertCanAttach(walk(), "facade")).not.toThrow();
  });

  it("accepts another photo for a station that is only received (a retake)", () => {
    const doc = walk({ stations: { facade: { key: "facade", status: "received", attempts: [] } } });
    expect(() => assertCanAttach(doc, "facade")).not.toThrow();
  });

  it("refuses a station that is not in the plan", () => {
    expect(refused(() => assertCanAttach(walk(), "cctv")).status).toBe(400);
  });

  it("refuses a skipped station, and a finished walk", () => {
    const skipped = walk({ stations: { facade: { key: "facade", status: "skipped", attempts: [] } } });
    expect(refused(() => assertCanAttach(skipped, "facade")).status).toBe(409);
    expect(refused(() => assertCanAttach(walk({ status: "done" }), "facade")).status).toBe(409);
  });
});

describe("assertToday", () => {
  it("refuses a walk that is not today's", () => {
    expect(() => assertToday("PW-00100010002-2000-01-01")).toThrow(PhotoWalkError);
  });

  it("refuses an id that is not a walk id", () => {
    expect(() => assertToday("nope")).toThrow(/Unknown walk/);
  });
});

describe("outcomeFor (the retake rule)", () => {
  const REASON = "Too dark or blurred to judge. Hold still and shoot again.";

  it("accepts a clean photo first time", () => {
    expect(outcomeFor(1, null)).toEqual({ done: true, forced: false });
  });

  it("asks for retakes while the retake allowance lasts", () => {
    for (let n = 1; n <= MAX_RETAKES; n++) expect(outcomeFor(n, REASON)).toEqual({ done: false, forced: false });
  });

  it("accepts and flags the photo once the allowance is used up", () => {
    expect(outcomeFor(MAX_RETAKES + 1, REASON)).toEqual({ done: true, forced: true });
  });
});

describe("pktStamp", () => {
  it("is Pakistan wall-clock time, five hours ahead of UTC", () => {
    expect(pktStamp(new Date("2026-12-04T19:30:00Z"))).toBe("2026-12-05 00:30:00");
  });
});
