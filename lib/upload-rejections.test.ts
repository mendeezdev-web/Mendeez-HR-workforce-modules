import { describe, expect, it } from "vitest";
import { rejectBatch, rejectionOf, rejectionsDoc, shownStatus } from "@/lib/upload-rejections";

const empty = rejectionsDoc(null);

describe("reject an uploader batch", () => {
  it("closes a checked or drafts batch with the reason, who and when", () => {
    for (const status of ["checked", "drafts"]) {
      const r = rejectBatch(empty, { id: 7, status }, "Ata", "2026-12-17 10:00:00", "  Photos are the wrong colour for three rows ");
      expect(r.ok).toBe(true);
      if (r.ok) expect(rejectionOf(r.doc, 7)).toEqual({ by: "Ata", at: "2026-12-17 10:00:00", reason: "Photos are the wrong colour for three rows" });
    }
    expect(Object.keys(empty.batches)).toEqual([]);
  });
  it("refuses a live batch, a second rejection and a reason that says nothing", () => {
    expect(rejectBatch(empty, { id: 1, status: "live" }, "Ata", "t", "Wrong prices all over")).toEqual({ ok: false, error: "status" });
    const once = rejectBatch(empty, { id: 2, status: "checked" }, "Ata", "t", "Wrong prices all over");
    if (!once.ok) throw new Error("x");
    expect(rejectBatch(once.doc, { id: 2, status: "checked" }, "Ata", "t", "Wrong prices again")).toEqual({ ok: false, error: "again" });
    expect(rejectBatch(empty, { id: 3, status: "checked" }, "Ata", "t", "bad")).toEqual({ ok: false, error: "reason" });
  });
  it("reads a damaged document as empty and shows rejected over the stored status", () => {
    expect(rejectionsDoc({ batches: { 1: { reason: 5 }, 2: { by: "A", at: "t", reason: "x y z" } } }).batches).toEqual({ "2": { by: "A", at: "t", reason: "x y z" } });
    expect(shownStatus("drafts", true)).toBe("rejected");
    expect(shownStatus("drafts", false)).toBe("drafts");
  });
});
