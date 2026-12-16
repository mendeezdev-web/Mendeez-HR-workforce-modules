import { describe, expect, it } from "vitest";
import type { RunMeta, Shipment } from "@/lib/types";
import { clearWaits, judgeAll, needsApproval, parseCourierFile, reconcileFile, runStatus, statusCat, summarise, courierKey } from "./courier-recon";

const sh = (p: Partial<Shipment> & { dc: string; cn: string }): Shipment => ({ date: "2026-11-01", order: "", courier: "M&P Courier", cancelled: false, ret_dc: "", ret_date: "", net: 1000, ...p });
const meta = (id: number, p: Partial<RunMeta> = {}): RunMeta => ({ id, courier: "M&P Courier", label: `run ${id}`, file_name: "", at: "", recheck_of: null, removed: false, ...p });

describe("statusCat / courierKey", () => {
  it("reads the courier's words in the right order", () => {
    expect(statusCat("Returned to shipper")).toBe("returned");
    expect(statusCat("Un-delivered")).toBe("in_transit");
    expect(statusCat("Delivered to consignee")).toBe("delivered");
    expect(statusCat("Cancelled")).toBe("cancelled");
    expect(courierKey("M&P Courier")).toBe("mnp");
    expect(courierKey("Blue Ex")).toBe("blueex");
  });
});

describe("reconcileFile", () => {
  // The M&P #26 shape: every row found in GTech, some of them red.
  const ships = [
    sh({ dc: "D1", cn: "111" }),
    sh({ dc: "D2", cn: "222", ret_dc: "R2" }), // delivered by courier, GTech posted a return -> red
    sh({ dc: "D3", cn: "333" }), // courier returned it, no return in GTech -> red
    sh({ dc: "D4", cn: "444", ret_dc: "R4" }),
  ];
  const rows = [
    { cn: "111", status: "Delivered", order: "", date: "2026-11-02" },
    { cn: "222", status: "Delivered", order: "", date: "2026-11-02" },
    { cn: "333", status: "Returned", order: "", date: "2026-11-02" },
    { cn: "444", status: "Returned", order: "", date: "2026-11-02" },
    { cn: "444", status: "Returned", order: "", date: "2026-11-02" },
    { cn: "999", status: "Delivered", order: "", date: "2026-11-02" },
  ];
  const { summary, result } = reconcileFile(rows, "M&P Courier", ships, "2026-12-01", "2026-01-01");

  it("never counts a red row as matched: the buckets add up to the rows", () => {
    expect(summary).toMatchObject({ rows: 6, matched: 2, red: 3, amber: 1, other: 0, found: 4 });
    expect(summary.matched + summary.red + summary.amber + summary.other).toBe(summary.rows);
  });
  it("flags each line", () => {
    expect(result.lines.map((l) => l.flag)).toEqual(["ok_delivered", "delivered_but_return_posted", "return_not_posted", "ok_returned", "duplicate_in_file", "not_in_gtech"]);
  });
  it("treats rows before the GTech window as not checked", () => {
    const r = reconcileFile([{ cn: "x", status: "Delivered", order: "", date: "2025-01-01" }], "M&P", [], "2026-12-01", "2025-06-01");
    expect(r.summary).toMatchObject({ other: 1, red: 0 });
  });
  it("summarise keeps the old 'found' figure apart", () => {
    expect(summarise([{ flag: "delivered_but_return_posted", dc: "D" }], { from: "", to: "" })).toMatchObject({ found: 1, matched: 0, red: 1 });
  });
});

describe("judgeAll / runStatus", () => {
  const lines = [
    { cn: "111", order: "", cat: "delivered" as const, date: "2026-11-02", flag: "ok_delivered" as const },
    { cn: "222", order: "", cat: "delivered" as const, date: "2026-11-02", flag: "delivered_but_return_posted" as const },
    { cn: "333", order: "", cat: "returned" as const, date: "2026-11-02", flag: "return_not_posted" as const },
  ];

  it("counts each CN once per run, by its current state, so clean + pending + resolved = CNs", () => {
    const ships = [sh({ dc: "D1", cn: "111" }), sh({ dc: "D2", cn: "222", ret_dc: "R2", net: 5000 }), sh({ dc: "D3", cn: "333", ret_dc: "R3" })]; // 333 fixed since
    const items = judgeAll([{ meta: meta(26), lines }], ships, "2026-01-01", "2026-12-01", {});
    expect(Object.fromEntries(items.map((i) => [i.key, i.status]))).toEqual({ "111": "clean", "222": "pending", "333": "resolved" });
    const st = runStatus(items).get(26)!;
    expect(st).toMatchObject({ current: 3, clean: 1, pending: 1, resolved: 1, pending_amt: 5000 });
    expect(st.clean + st.pending + st.resolved).toBe(st.current);
  });
  it("lets a re-check replace the run it re-checked, and the latest file speak for a CN", () => {
    const items = judgeAll([
      { meta: meta(25), lines },
      { meta: meta(26, { recheck_of: 25 }), lines: lines.slice(0, 2) },
      { meta: meta(27), lines: [{ cn: "222", order: "", cat: "returned", date: "2026-11-05", flag: "ok_returned" }] },
    ], null, "", "2026-12-01", {});
    expect(items.find((i) => i.key === "222")).toMatchObject({ run: 27, status: "resolved", how: "a later courier file settled it" });
    expect(items.some((i) => i.run === 25)).toBe(false);
  });
  it("a written clear resolves a pending item; an awaiting one stays pending", () => {
    const clears = { "222": { by: "a", name: "A", at: "", reason: "checked with courier", problem: "delivered_but_return_posted", amount: 1 }, "333": { by: "a", name: "A", at: "", reason: "x", problem: "", amount: 1, awaiting: true } };
    const items = judgeAll([{ meta: meta(1), lines }], null, "", "2026-12-01", clears);
    expect(items.find((i) => i.key === "222")).toMatchObject({ status: "resolved", cleared: true });
    expect(items.find((i) => i.key === "333")).toMatchObject({ status: "pending", awaiting: true });
  });
  it("needs approval for big clears of delivered-but-return-posted", () => {
    expect(needsApproval([{ now: "delivered_but_return_posted", amount: 6000 }, { now: "delivered_but_return_posted", amount: 6000 }])).toBe(true);
    expect(needsApproval([{ now: "delivered_but_return_posted", amount: null }])).toBe(true);
    expect(needsApproval([{ now: "return_not_posted", amount: 50000 }])).toBe(false);
  });
});

describe("parseCourierFile", () => {
  it("finds the columns by their header", () => {
    const r = parseCourierFile([["Booking Date", "CN #", "Order Ref No", "Status"], ["05/11/2026", "5035898335", "#188709_1", "Delivered"], ["", "", "", ""]]);
    expect(r.rows).toEqual([{ cn: "5035898335", status: "Delivered", order: "#188709_1", date: "2026-11-05" }]);
  });
  it("refuses a file with no status column", () => {
    expect(parseCourierFile([["CN"], ["1"]]).error).not.toBe("");
  });
});

describe("clearWaits", () => {
  const big = "delivered_but_return_posted";
  it("is final for an approver, whatever the amount or the history", () => {
    expect(clearWaits({ approver: true, problem: big, overLimit: true, waitedBefore: true })).toBe(false);
  });
  it("waits when the day's total is over the limit", () => {
    expect(clearWaits({ approver: false, problem: big, overLimit: true, waitedBefore: false })).toBe(true);
  });
  it("waits again for an item that waited before, even when it is small now", () => {
    expect(clearWaits({ approver: false, problem: big, overLimit: false, waitedBefore: true })).toBe(true);
  });
  it("never holds back other problems", () => {
    expect(clearWaits({ approver: false, problem: "cn_not_in_gtech", overLimit: true, waitedBefore: true })).toBe(false);
  });
});
