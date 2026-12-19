import { describe, expect, it } from "vitest";
import { buildEntry, checkApprovalPicture, reviewEntry, sdDoc, summarize, type SdInput } from "@/lib/special-discount";

const input: SdInput = { shop: "00100010003", customer: "Ali Raza", phone: "0300-1234567", bill: "m-118", pct: "25", amount: "4,200", category: "vip", reason: "Mall manager's guest", approvalText: "Ok give him 25% on this bill - Atta", approvalSlip: "" };
const empty = sdDoc(null);
const make = (doc = empty, i: Partial<SdInput> = {}) => buildEntry(doc, { ...input, ...i }, "shop@mendeez.com", "2026-12-19 11:00:00", "2026-12-19");

describe("special discount entry", () => {
  it("takes a complete entry and numbers it", () => {
    const r = make();
    expect(r.ok && r.entry).toMatchObject({ id: "SD-0001", bill: "M-118", pct: 25, amount: 4200, phone: "03001234567", customer: "Ali Raza", review: null });
  });
  it("refuses each missing part with its own code", () => {
    expect(make(empty, { shop: "" })).toEqual({ ok: false, error: "shop" });
    expect(make(empty, { customer: "A" })).toEqual({ ok: false, error: "customer" });
    expect(make(empty, { phone: "123" })).toEqual({ ok: false, error: "phone" });
    expect(make(empty, { bill: "  " })).toEqual({ ok: false, error: "bill" });
    expect(make(empty, { pct: "0" })).toEqual({ ok: false, error: "pct" });
    expect(make(empty, { pct: "150" })).toEqual({ ok: false, error: "pct" });
    expect(make(empty, { amount: "" })).toEqual({ ok: false, error: "amount" });
    expect(make(empty, { category: "other" })).toEqual({ ok: false, error: "category" });
    expect(make(empty, { reason: "ok" })).toEqual({ ok: false, error: "reason" });
  });
  it("needs the CEO's approval as a picture or as written text", () => {
    expect(make(empty, { approvalText: "", approvalSlip: "" })).toEqual({ ok: false, error: "approval" });
    expect(make(empty, { approvalText: "yes", approvalSlip: "" })).toEqual({ ok: false, error: "approval" });
    expect(make(empty, { approvalText: "", approvalSlip: "CS-00100010003-1766000000000" }).ok).toBe(true);
  });
  it("is one manual bill, once: the same bill number at the same shop is refused, at another shop it is not", () => {
    const first = make();
    if (!first.ok) throw new Error("x");
    const doc = { entries: [first.entry] };
    expect(make(doc, { bill: "M-118" })).toEqual({ ok: false, error: "bill_used" });
    expect(make(doc, { bill: "m-118 " })).toEqual({ ok: false, error: "bill_used" });
    expect(make(doc, { shop: "00100010004" }).ok).toBe(true);
    const second = make(doc, { bill: "M-119" });
    expect(second.ok && second.entry.id).toBe("SD-0002");
  });
});

describe("review and summary", () => {
  const a = make();
  if (!a.ok) throw new Error("x");
  const doc = { entries: [a.entry] };
  it("confirms, and a dispute needs a reason", () => {
    const ok = reviewEntry(doc, "SD-0001", "confirmed", "", "ceo", "t");
    expect(ok.ok && ok.doc.entries[0].review).toMatchObject({ status: "confirmed", by: "ceo" });
    expect(reviewEntry(doc, "SD-0001", "disputed", "", "ceo", "t")).toEqual({ ok: false, error: "review" });
    expect(reviewEntry(doc, "SD-0009", "confirmed", "", "ceo", "t").ok).toBe(false);
  });
  it("counts the month, what waits, and entries off the standard percent", () => {
    const other = make(doc, { bill: "X1", pct: "40", amount: "1000" });
    if (!other.ok) throw new Error("x");
    const s = summarize([a.entry, other.entry, { ...a.entry, id: "SD-0003", date: "2026-11-30" }], "2026-12");
    expect(s).toMatchObject({ count: 2, amount: 5200, waiting: 2, disputed: 0, offRate: 1 });
    expect(s.shops[0]).toMatchObject({ count: 2, amount: 5200 });
  });
  it("reads a damaged document as empty", () => {
    expect(sdDoc({ entries: [null, { id: 5 }, { id: "SD-1", shop: "s", category: "bad" }] }).entries).toEqual([]);
  });
});

describe("approval picture", () => {
  it("accepts a JPEG or a PNG phone screenshot and nothing else", () => {
    expect(checkApprovalPicture("image/jpeg", Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBeNull();
    expect(checkApprovalPicture("image/png", Buffer.from([0x89, 0x50, 0x4e, 0x47, 1]))).toBeNull();
    expect(checkApprovalPicture("image/png", Buffer.from([0xff, 0xd8, 0xff]))).toBe("type");
    expect(checkApprovalPicture("image/gif", Buffer.from([0x47]))).toBe("type");
    expect(checkApprovalPicture("image/jpeg", Buffer.alloc(0))).toBe("size");
  });
});
