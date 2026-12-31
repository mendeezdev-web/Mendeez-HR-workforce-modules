import { describe, expect, it } from "vitest";
import { addLine, askEffect, askToSend, asksOf, ceilingFor, closeStale, decideAsk, moveDraft, needsAta, waitingAsks, withdrawAsk } from "./buy-limit";
import { emptyDrafts, type Result } from "./buy-order";
import type { BuyLimits, PoDraftsDoc, PoLineInput } from "./types";

const who = (by: string) => ({ by, byName: by.split("@")[0], at: "2026-12-31 10:00:00" });
const PLAN = who("planner@example.com");
const OTHER = who("other@example.com");
const ATA = who("ata@mendeez.com");
const ATA2 = who("xsatta@gmail.com");
const TECH = who("techmaster@mendeez.com");
const WHY = "Eid stock is late";
const limits = (ceiling: number | null, sendLimit: number | null = null): BuyLimits => ({ ceiling, sendLimit });
/** `cost` is the whole line */
const line = (cat: string, cost: number, over: Partial<PoLineInput> = {}): PoLineInput => ({ supplier: "Mill A", cat, pcs: 100, sizes: [], cost_each: cost / 100, moq_note: null, need: 100, lead: 3, cover: 2, note: "", ...over });
const ok = (r: Result): PoDraftsDoc => {
  if (!r.ok) throw new Error(r.error);
  return r.doc;
};
const code = (r: Result) => (r.ok ? "ok" : r.error);
/** drafts made while there was no ceiling, one per supplier */
const start = (...costs: number[]) => costs.reduce((doc, c, i) => ok(addLine(doc, line("Shirts", c, { supplier: `Mill ${i}` }), "", PLAN, limits(null))), emptyDrafts());
const approve = (doc: PoDraftsDoc, by = ATA) => {
  const a = waitingAsks(doc)[0];
  return decideAsk(doc, a.id, "approved", "", askEffect(doc, a)?.print ?? "", by);
};

describe("the ceiling counts for its own month only", () => {
  it("not set, or set for another month: no limit", () => {
    expect(ceilingFor({ open_to_buy_pkr: 500, open_to_buy_month: "2026-12" }, "2026-12")).toBe(500);
    expect(ceilingFor({ open_to_buy_pkr: 0, open_to_buy_month: "2026-12" }, "2026-12")).toBe(0);
    for (const p of [null, {}, { open_to_buy_pkr: null, open_to_buy_month: "2026-12" }, { open_to_buy_pkr: 500, open_to_buy_month: "2026-11" }, { open_to_buy_pkr: 500 }]) expect(ceilingFor(p, "2026-12")).toBeNull();
  });
});

describe("adding a line", () => {
  it("fits exactly at the ceiling, and one rupee more is refused", () => {
    const doc = start(600_000);
    expect(code(addLine(doc, line("Polos", 400_000), "", PLAN, limits(1_000_000)))).toBe("ok");
    expect(code(addLine(doc, line("Polos", 400_100), "", PLAN, limits(1_000_000)))).toBe("over");
    expect(code(addLine(doc, line("Polos", 400_100), "ok", PLAN, limits(1_000_000)))).toBe("over");
    expect(code(addLine(doc, line("Polos", 9_000_000), "", PLAN, limits(null)))).toBe("ok");
  });
  it("counts sent orders, not received or cancelled ones", () => {
    let doc = start(600_000, 300_000);
    doc = ok(moveDraft(doc, "PD-0001", "sent", PLAN, limits(null)));
    expect(code(addLine(doc, line("Polos", 200_000), "", PLAN, limits(1_000_000)))).toBe("over");
    doc = ok(moveDraft(doc, "PD-0001", "received", PLAN, limits(1_000_000)));
    expect(code(addLine(doc, line("Polos", 200_000), "", PLAN, limits(1_000_000)))).toBe("ok");
  });
  it("replacing a line with a smaller one is allowed also when the total is over", () => {
    const doc = start(900_000);
    expect(code(addLine(doc, line("Shirts", 800_000, { supplier: "Mill 0" }), "", PLAN, limits(500_000)))).toBe("ok");
    expect(code(addLine(doc, line("Shirts", 950_000, { supplier: "Mill 0" }), "", PLAN, limits(500_000)))).toBe("over");
  });
  it("a cost that is not known cannot be checked, so with a ceiling it is not let through", () => {
    expect(code(addLine(emptyDrafts(), line("Polos", 0), "", PLAN, limits(1_000_000)))).toBe("nocost");
    expect(code(addLine(emptyDrafts(), line("Polos", 0), "", PLAN, limits(null)))).toBe("ok");
  });
  it("with a reason it waits for Ata: no order changes, and asking again replaces the first ask", () => {
    const doc = start(600_000);
    const r = addLine(doc, line("Polos", 500_000), WHY, PLAN, limits(1_000_000));
    expect(r).toMatchObject({ ok: true, asked: true });
    const asked = ok(r);
    expect(asked.drafts).toEqual(doc.drafts);
    const twice = ok(addLine(asked, line("Polos", 450_000), WHY, OTHER, limits(1_000_000)));
    expect(waitingAsks(twice).map((a) => [a.id, a.by])).toEqual([["BA-0002", OTHER.by]]);
  });
  it("Ata cannot ask Ata: an own order over the ceiling is refused", () => {
    for (const me of [ATA, ATA2]) expect(code(addLine(start(600_000), line("Polos", 500_000), WHY, me, limits(1_000_000)))).toBe("own");
  });
});

describe("Ata's decision", () => {
  const asked = () => ok(addLine(start(600_000), line("Polos", 500_000, { supplier: "Mill 0" }), WHY, PLAN, limits(1_000_000)));

  it("puts the line in, in the name of the person who asked, and the order may be sent", () => {
    const doc = ok(approve(asked()));
    expect(doc.drafts[0]).toMatchObject({ cost: 1_100_000, updated_by: PLAN.by, ok: { by: ATA.by } });
    expect(asksOf(doc)[0]).toMatchObject({ status: "approved", decided_by: ATA.by });
    expect(code(moveDraft(doc, "PD-0001", "sent", PLAN, limits(1_000_000, 50_000)))).toBe("ok");
    expect(code(approve({ ...doc, asks: asked().asks }, OTHER))).toBe("ata");
  });
  it("only Ata decides, by name: not planning, not the tech master", () => {
    for (const me of [PLAN, OTHER, TECH]) expect(code(approve(asked(), me))).toBe("ata");
  });
  it("nobody decides their own, also not from the other login", () => {
    const doc = asked();
    const own = { ...doc, asks: asksOf(doc).map((a) => ({ ...a, by: ATA.by })) };
    expect(code(approve(own, ATA))).toBe("own");
    expect(code(approve(own, ATA2))).toBe("own");
  });
  it("a decline needs a reason and changes no order; a decided ask cannot be decided again", () => {
    const doc = asked();
    expect(code(decideAsk(doc, "BA-0001", "declined", "", "", ATA))).toBe("why");
    const no = ok(decideAsk(doc, "BA-0001", "declined", "Too much stock", "", ATA));
    expect(no.drafts).toEqual(doc.drafts);
    expect(asksOf(no)[0]).toMatchObject({ status: "declined", note: "Too much stock" });
    expect(code(decideAsk(no, "BA-0001", "approved", "", "", ATA))).toBe("asked");
    expect(code(decideAsk(doc, "BA-0001", "yes", "", "", ATA))).toBe("asked");
  });
  it("approves only what the page showed", () => {
    const doc = asked();
    const seen = askEffect(doc, waitingAsks(doc)[0])!.print;
    const changed = ok(addLine(doc, line("Caps", 100_000), "", OTHER, limits(1_000_000)));
    expect(code(decideAsk(changed, "BA-0001", "approved", "", seen, ATA))).toBe("moved");
    expect(code(decideAsk(doc, "BA-0001", "approved", "", seen, ATA))).toBe("ok");
  });
  it("can be withdrawn only by the person who asked", () => {
    expect(code(withdrawAsk(asked(), "BA-0001", OTHER))).toBe("asked");
    expect(waitingAsks(ok(withdrawAsk(asked(), "BA-0001", PLAN)))).toEqual([]);
  });
});

describe("marking an order as sent", () => {
  it("above Ata's amount it needs Ata, exactly at it not, and with no amount set nothing is added", () => {
    const doc = start(200_000);
    expect(code(moveDraft(doc, "PD-0001", "sent", PLAN, limits(null, 200_000)))).toBe("ok");
    expect(code(moveDraft(doc, "PD-0001", "sent", PLAN, limits(null, 199_999)))).toBe("needs-ata");
    expect(code(moveDraft(doc, "PD-0001", "sent", PLAN, limits(null, null)))).toBe("ok");
    expect(code(moveDraft(doc, "PD-0001", "cancelled", PLAN, limits(null, 1)))).toBe("ok");
  });
  it("goes through an ask with a reason, and a line added after the approval needs Ata again", () => {
    const l = limits(null, 100_000);
    const doc = start(200_000);
    expect(code(askToSend(doc, "PD-0001", "", PLAN, l))).toBe("reason");
    expect(code(askToSend(doc, "PD-0001", WHY, ATA, l))).toBe("own");
    expect(code(askToSend(doc, "PD-0001", WHY, PLAN, limits(null, null)))).toBe("noneed");
    const yes = ok(approve(ok(askToSend(doc, "PD-0001", WHY, PLAN, l))));
    expect(yes.drafts[0].status).toBe("draft");
    expect(code(moveDraft(yes, "PD-0001", "sent", PLAN, l))).toBe("ok");
    const more = ok(addLine(yes, line("Caps", 100, { supplier: "Mill 0" }), "", PLAN, l));
    expect(code(moveDraft(more, "PD-0001", "sent", PLAN, l))).toBe("needs-ata");
  });
  it("Ata may send planning's order without an ask, not one Ata wrote", () => {
    const l = limits(null, 100_000);
    expect(ok(moveDraft(start(200_000), "PD-0001", "sent", ATA, l)).drafts[0]).toMatchObject({ status: "sent", ok: { by: ATA.by } });
    const own = ok(addLine(emptyDrafts(), line("Shirts", 200_000), "", ATA, limits(null)));
    expect(code(moveDraft(own, "PD-0001", "sent", ATA2, l))).toBe("own");
  });
  it("a ceiling set below what is already drafted holds those drafts, and leaves sent orders as they are", () => {
    const doc = ok(moveDraft(start(600_000, 300_000), "PD-0001", "sent", PLAN, limits(null)));
    const l = limits(500_000);
    expect(code(moveDraft(doc, "PD-0002", "sent", PLAN, l))).toBe("needs-ata");
    expect(code(moveDraft(doc, "PD-0001", "received", PLAN, l))).toBe("ok");
    expect(needsAta(doc, doc.drafts[1], limits(900_000))).toBe(false);
  });
  it("an order inside the ceiling is not held because Ata approved another one over it", () => {
    const l = limits(1_000_000);
    const doc = ok(approve(ok(addLine(start(600_000), line("Polos", 500_000), WHY, PLAN, l))));
    expect(doc.drafts).toHaveLength(2);
    for (const d of doc.drafts) expect(needsAta(doc, d, l)).toBe(false);
  });
  it("an ask to send closes when the order was sent or cancelled meanwhile", () => {
    const doc = ok(askToSend(start(200_000), "PD-0001", WHY, PLAN, limits(null, 1)));
    expect(closeStale(doc, "now")).toBe(doc);
    const gone = closeStale(ok(moveDraft(doc, "PD-0001", "cancelled", PLAN, limits(null, 1))), "now");
    expect(waitingAsks(gone)).toEqual([]);
  });
});
