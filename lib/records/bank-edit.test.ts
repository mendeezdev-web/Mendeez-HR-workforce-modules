// Editing a bank book entry: what is saved, what is recorded, and what is refused. The database is a stand-in.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BookEntry } from "@/lib/types";

const db = vi.hoisted(() => ({ dbSelect: vi.fn(), dbUpdate: vi.fn(), dbInsert: vi.fn(), dbInsertIgnore: vi.fn(), eq: (v: string | number) => `eq.${encodeURIComponent(String(v))}` }));
vi.mock("@/lib/api/db", () => db);
import { DuplicateEntry, editBookEntry, voidBookEntry } from "./bank";
import { planBook } from "@/lib/finance/bank-old";
import { bookChangeText } from "@/lib/finance/bank-recon";

const entry = (o: Partial<BookEntry> = {}): BookEntry => ({
  id: "BB-00732", seq: 732, account: "hmb", date: "2026-12-12", mode: "out", type: "cheque_payment", dept: "head_office", gl_code: "0201010001", gl_name: "Creditors",
  amount: 80000, ref: "", note: "", by: "a@x.com", by_name: "A", at: "2026-12-12T10:00:00.000Z", void: false, ...o,
});
const book = (...es: BookEntry[]) => {
  db.dbSelect.mockImplementation(async (_t: string, q: string) => (/offset=[1-9]/.test(q) ? [] : es.map((doc) => ({ id: doc.id, doc }))));
};
const fields = (o: Partial<BookEntry> = {}) => { const { account, date, mode, type, dept, gl_code, gl_name, amount, ref, note } = entry(o); return { account, date, mode, type, dept, gl_code, gl_name, amount, ref, note }; };

beforeEach(() => { vi.clearAllMocks(); db.dbUpdate.mockResolvedValue([{}]); });

describe("editing a bank book entry", () => {
  it("keeps the number, who entered it and when, and records the old and new values", async () => {
    book(entry());
    const changes = await editBookEntry("BB-00732", "", fields({ ref: "195162808", amount: 80500, date: "2026-12-13" }), "b@x.com", "B", false);
    expect(changes.map(bookChangeText)).toEqual(["date 2026-12-12 to 2026-12-13", "amount Rs 80,000 to Rs 80,500", "reference blank to 195162808"]);
    const [, filter, values] = db.dbUpdate.mock.calls[0];
    expect(values).toMatchObject({ account: "hmb", entry_date: "2026-12-13", doc: { id: "BB-00732", seq: 732, by: "a@x.com", at: "2026-12-12T10:00:00.000Z", ref: "195162808", void: false, edits: [{ by: "b@x.com", by_name: "B", changes }] } });
    expect(values.doc.edited_at).toBe(values.doc.edits[0].at);
    expect(filter).toContain("doc->>edited_at=is.null");
  });

  it("adds to the earlier edits instead of replacing them", async () => {
    const first = { at: "2026-12-20T08:00:00.000Z", by: "a@x.com", by_name: "A", changes: [{ field: "note" as const, from: "", to: "x" }] };
    book(entry({ note: "x", edited_at: first.at, edits: [first] }));
    await editBookEntry("BB-00732", first.at, fields({ note: "y" }), "b@x.com", "B", false);
    expect(db.dbUpdate.mock.calls[0][2].doc.edits).toHaveLength(2);
    expect(db.dbUpdate.mock.calls[0][2].doc.edits[0]).toEqual(first);
  });

  it("refuses a void entry, an unchanged form, an old version and a double entry", async () => {
    book(entry({ void: true }));
    await expect(editBookEntry("BB-00732", "", fields({ ref: "1" }), "b", "B", false)).rejects.toThrow("is void");
    book(entry());
    await expect(editBookEntry("BB-00732", "", fields(), "b", "B", false)).rejects.toThrow("Nothing was changed");
    book(entry({ edited_at: "2026-12-20T08:00:00.000Z" }));
    await expect(editBookEntry("BB-00732", "", fields({ ref: "1" }), "b", "B", false)).rejects.toThrow("changed by someone else");
    book(entry(), entry({ id: "BB-00800", ref: "195162808" }));
    await expect(editBookEntry("BB-00732", "", fields({ ref: "195162808" }), "b", "B", false)).rejects.toBeInstanceOf(DuplicateEntry);
    expect(db.dbUpdate).not.toHaveBeenCalled();
  });

  it("tells the second of two people saving at the same moment", async () => {
    book(entry());
    db.dbUpdate.mockResolvedValue([]);
    await expect(editBookEntry("BB-00732", "", fields({ ref: "1" }), "b", "B", false)).rejects.toThrow("changed by someone else");
    await expect(voidBookEntry("BB-00732", "wrong amount", "b", "B")).rejects.toThrow("voided or edited");
  });

  it("keeps the GL name when the GL list could not be read, but not for another code", async () => {
    book(entry());
    await editBookEntry("BB-00732", "", fields({ ref: "1", gl_name: "" }), "b", "B", false);
    expect(db.dbUpdate.mock.calls[0][2].doc.gl_name).toBe("Creditors");
    await editBookEntry("BB-00732", "", fields({ gl_code: "0201010002", gl_name: "" }), "b", "B", false);
    expect(db.dbUpdate.mock.calls[1][2].doc.gl_name).toBe("");
  });

  it("is never overwritten by the import from the old dashboard", () => {
    const here = entry({ amount: 90000, edited_at: "2026-12-20T08:00:00.000Z" });
    expect(planBook([entry()], [here])).toMatchObject({ add: [], update: [], conflicts: [], same: 1 });
    expect(planBook([entry({ void: true })], [here])).toMatchObject({ update: [], same: 0, conflicts: [{ here }] });
  });
});
