import { describe, expect, it } from "vitest";
import { linkMap, linksDoc, removeLink, setLink } from "@/lib/courier-links";
import { feedIndex } from "@/lib/finance/courier-recon";

const known = (cn: string) => cn === "AB12345" || cn === "ZZ99999";
const base = { note: "re-shipped", by: "f@x", by_name: "Finance", at: "t" };

describe("second CN links", () => {
  it("links a courier CN to a parcel GTech holds", () => {
    const r = setLink(linksDoc(null), { ...base, first: "ab-12345", second: "xy 777 888" }, known);
    expect(r.ok).toBe(true);
    if (r.ok) expect(linkMap(r.doc)).toEqual({ AB12345: "XY777888" });
  });
  it("refuses bad numbers, the same number, an unknown parcel and a number already used", () => {
    const doc = linksDoc(null);
    expect(setLink(doc, { ...base, first: "AB1", second: "XY777888" }, known)).toEqual({ ok: false, error: "first" });
    expect(setLink(doc, { ...base, first: "AB12345", second: "1" }, known)).toEqual({ ok: false, error: "second" });
    expect(setLink(doc, { ...base, first: "AB12345", second: "AB12345" }, known)).toEqual({ ok: false, error: "same" });
    expect(setLink(doc, { ...base, first: "QQ00000", second: "XY777888" }, known)).toEqual({ ok: false, error: "not-in-gtech" });
    expect(setLink(doc, { ...base, first: "AB12345", second: "ZZ99999" }, known)).toEqual({ ok: false, error: "taken" });
    const one = setLink(doc, { ...base, first: "AB12345", second: "XY777888" }, known);
    if (one.ok) expect(setLink(one.doc, { ...base, first: "ZZ99999", second: "XY777888" }, known)).toEqual({ ok: false, error: "taken" });
  });
  it("keeps the earlier second CN when a link is replaced, and removes on request", () => {
    const one = setLink(linksDoc(null), { ...base, first: "AB12345", second: "XY777888" }, known);
    if (!one.ok) throw new Error("setup");
    const two = setLink(one.doc, { ...base, first: "AB12345", second: "XY999000", at: "t2" }, known);
    if (!two.ok) throw new Error("setup");
    expect(two.doc.links.AB12345.prev).toEqual([{ cn2: "XY777888", by: "f@x", at: "t" }]);
    expect(removeLink(two.doc, "ab 12345").links).toEqual({});
  });
  it("lets the matching find the parcel by its second CN", () => {
    const sh = { dc: "ONV-1", cn: "AB12345", order: "", date: "2026-12-01", courier: "", cancelled: false, net: 1, ret_dc: "", ret_date: "" };
    const F = feedIndex([sh as never], { AB12345: "XY777888" });
    expect(F.second.get("XY777888")).toBe(F.byCn.get("AB12345"));
  });
});

describe("pending list with a link", () => {
  it("a courier CN GTech does not know turns clean once linked", async () => {
    const { judgeAll } = await import("@/lib/finance/courier-recon");
    const sh = { dc: "ONV-1", cn: "AB12345", order: "", date: "2026-12-01", courier: "x", cancelled: false, net: 500, ret_dc: "", ret_date: "" };
    const run = [{ meta: { id: 1, courier: "x", label: "", file_name: "", at: "", recheck_of: null, removed: false }, lines: [{ cn: "XY777888", order: "", cat: "delivered" as const, date: "2026-12-02", flag: "not_in_gtech" as const }] }];
    const without = judgeAll(run, [sh as never], "2025-02-01", "2026-12-10", {});
    expect(without[0].status).toBe("pending");
    const withLink = judgeAll(run, [sh as never], "2025-02-01", "2026-12-10", {}, { AB12345: "XY777888" });
    expect(withLink[0].status).toBe("resolved");
    expect(withLink[0].gtech_dc).toBe("ONV-1");
  });
});
