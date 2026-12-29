import { describe, expect, it } from "vitest";
import { plan, reconcile, totals } from "../scripts/cash/match.mjs";

type Entry = { id: string; store: string; type: string; date: string; at: string; amount: number; void?: boolean; details?: Record<string, unknown> };
const e = (id: string, over: Partial<Entry> = {}): Entry => ({ id, store: "00100010018", type: "expense", date: "2026-12-08", at: "2026-12-08 12:00:00", amount: 200, details: { category: "0001", what: "water" }, ...over });
const states = (old: Entry[], now: Entry[]) => reconcile(old, now, "2026-12-05").rows.map((r: { state: string }) => r.state);

describe("finding an old entry in the new book", () => {
  it("never matches on the entry number alone", () => {
    expect(states([e("018-00410")], [e("018-00410", { amount: 900, details: { category: "0002", what: "fuel" } })])).toEqual(["missing"]);
  });
  it("needs the same shop, day, type and amount", () => {
    expect(states([e("a")], [e("b", { at: "2026-12-08 15:00:00" })])).toEqual(["matched"]);
    expect(states([e("a")], [e("b", { store: "00100010003" })])).toEqual(["missing"]);
    expect(states([e("a")], [e("b", { at: "x", date: "2026-12-20" })])).toEqual(["missing"]);
  });
  it("lets one new entry answer for one old entry only", () => {
    expect(states([e("a"), e("b", { at: "2026-12-08 12:05:00" })], [e("c", { at: "2026-12-08 13:00:00" })]).sort()).toEqual(["matched", "missing"]);
  });
  it("reads a bank slip number whatever is typed around it, and doubts a different one", () => {
    const dep = (id: string, bank_ref: string) => e(id, { type: "deposit", amount: 36536, at: id, details: { bank_ref } });
    expect(states([{ ...dep("a", "HBL SLIP 74688476"), at: "2026-12-08 1" }], [dep("b", "74688476")])).toEqual(["matched"]);
    expect(states([{ ...dep("a", "75598565"), at: "2026-12-08 1" }], [dep("b", "7558565")])).toEqual(["doubtful"]);
  });
  it("reads a card batch by its number, not by what the machine is called", () => {
    const card = (id: string, batch: string, terminal: string) => e(id, { type: "card_settlement", amount: 51000, at: `2026-12-08 ${id}`, details: { batch, terminal } });
    expect(states([card("1", "010534", "3")], [card("2", "010534", "10128200")])).toEqual(["matched"]);
    expect(states([card("1", "010534", "3")], [card("2", "010539", "3")])).toEqual(["doubtful"]);
  });
  it("matches a reward by its bills on any day", () => {
    const reward = (id: string, date: string) => e(id, { date, at: `${date} ${id}`, amount: 750, details: { category: "reward", bills: ["SMMC-151226-0009"] } });
    expect(states([reward("1", "2026-12-16")], [reward("2", "2026-12-15")])).toEqual(["matched"]);
  });
  it("asks a person when the match was voided, or is under another head", () => {
    expect(states([e("a")], [e("b", { at: "2026-12-08 15:00:00", void: true })])).toEqual(["doubtful"]);
    expect(states([e("a")], [e("b", { at: "2026-12-08 15:00:00", details: { category: "0003", what: "rickshaw" } })])).toEqual(["doubtful"]);
  });
  it("leaves out what was voided in the old app, reviews and earlier days", () => {
    const r = reconcile([e("a", { void: true }), e("b", { type: "reward_review" }), e("c", { at: "2026-12-04 10:00:00" })], [], "2026-12-05");
    expect([r.rows.length, r.voided.length]).toEqual([0, 1]);
  });
  it("adds up counts and rupees per shop", () => {
    const { rows } = reconcile([e("a"), e("b", { amount: 999 })], [e("c", { at: "2026-12-08 13:00:00" })], "2026-12-05");
    expect(totals(rows).get("00100010018")).toEqual({ matched: [1, 200], missing: [1, 999], doubtful: [0, 0] });
  });
});

describe("the import", () => {
  const old = [e("018-00001", { amount: 111 }), e("018-00002", { amount: 222, at: "2026-12-08 11:00:00" }), e("018-00003", { amount: 333 })];
  const now = [e("018-00500", { amount: 5 })];
  const ids = ["00100010018/018-00001", "00100010018/018-00002"];
  it("adds only what was approved, oldest first, with a new number and the old one kept", () => {
    const { add } = plan(old, now, ids, "test", "2026-12-05");
    expect(add.map((x: Entry) => [x.id, x.amount, x.details?.legacy_id])).toEqual([["018-00501", 222, "018-00002"], ["018-00502", 111, "018-00001"]]);
  });
  it("adds nothing the second time", () => {
    const first = plan(old, now, ids, "test", "2026-12-05").add;
    const again = plan(old, [...now, ...first], ids, "test", "2026-12-05");
    expect(again.add).toEqual([]);
    expect(again.skipped).toHaveLength(2);
  });
  it("skips an approved entry that is in the new book already, or was voided", () => {
    const r = plan([...old, e("018-00004", { void: true })], [e("018-00600", { amount: 111, at: "2026-12-08 14:00:00" })], [ids[0], "00100010018/018-00004"], "test", "2026-12-05");
    expect(r.add).toEqual([]);
    expect(r.skipped).toHaveLength(2);
  });
});
