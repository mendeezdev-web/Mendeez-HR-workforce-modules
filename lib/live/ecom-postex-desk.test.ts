import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api/db", () => ({ dbSelect: async () => [], dbUpsert: async () => undefined }));
vi.mock("@/lib/api/postex", () => ({ keepRunning: () => undefined, postexConfigured: () => false, postexGet: async () => ({}), postexMissing: () => "", postexOrders: async () => [], postexWhy: () => "" }));

import { hist, pay } from "@/lib/constants";
import type { PxHistory } from "@/lib/types";
import { historyOf, mergeDetailRows, payOf } from "./ecom-postex-desk";

const history = (attempts: number): PxHistory => ({ last: null, attempts, att_at: "", att_reason: "", ret_at: "", events: [] });

beforeEach(() => {
  hist.clear();
  pay.clear();
});

describe("saved PostEx parcel reads", () => {
  it("loads a saved history and payment state for a parcel this server never asked about", () => {
    const newest = mergeDetailRows([
      { cn: "CN1", kind: "hist", read_at: 1000, st: "Attempted", doc: history(2) },
      { cn: "CN1", kind: "pay", read_at: 2000, st: null, doc: { settle: true, sdate: "2026-12-10", cpr: "R-1" } },
    ]);
    expect(newest).toBe(2000);
    expect(historyOf("CN1")?.attempts).toBe(2);
    expect(payOf("CN1")).toEqual({ settle: true, sdate: "2026-12-10", cpr: "R-1" });
  });

  it("keeps the newer read when a saved row is older than what is in memory", () => {
    hist.set("CN1", { at: 5000, st: "Attempted", h: history(3) });
    pay.set("CN1", { at: 5000, p: { settle: true, sdate: "2026-12-12", cpr: "R-2" } });
    mergeDetailRows([
      { cn: "CN1", kind: "hist", read_at: 1000, st: "Booked", doc: history(1) },
      { cn: "CN1", kind: "pay", read_at: 1000, st: null, doc: { settle: false, sdate: "", cpr: "" } },
    ]);
    expect(historyOf("CN1")?.attempts).toBe(3);
    expect(payOf("CN1")?.settle).toBe(true);
  });

  it("skips rows that are not usable", () => {
    mergeDetailRows([
      { cn: "", kind: "pay", read_at: 1, st: null, doc: { settle: true, sdate: "", cpr: "" } },
      { cn: "CN2", kind: "pay", read_at: Number.NaN, st: null, doc: { settle: true, sdate: "", cpr: "" } },
      { cn: "CN3", kind: "pay", read_at: 1, st: null, doc: null },
    ]);
    expect(pay.size).toBe(0);
  });
});
