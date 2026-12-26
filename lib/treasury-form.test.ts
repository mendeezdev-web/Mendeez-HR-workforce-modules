import { describe, expect, it } from "vitest";
import type { TreasuryDoc } from "@/lib/types";
import { readTreasuryForm } from "@/lib/treasury-form";

const CURRENT: TreasuryDoc = {
  schema_version: 1,
  drive_folder_url: "",
  assumptions: { cash_collection_pct: 80, weekly_opex_pkr: { "2026-12-01": 500000 }, notes: "kept" },
  payables: [],
  receivables: [],
  notes: "",
};

/** Builds the repeated-field getter the page would send. Rows are given as objects, one per row. */
function form(rows: Record<string, Record<string, string>[]> = {}, over: Partial<{ pct: string; notes: string; url: string }> = {}) {
  const values: Record<string, string[]> = {};
  for (const [list, items] of Object.entries(rows)) {
    for (const item of items) {
      for (const [field, v] of Object.entries(item)) (values[`${list}.${field}`] ||= []).push(v);
    }
  }
  return {
    get: (name: string) => values[name] ?? [],
    cash_collection_pct: over.pct ?? "80",
    notes: over.notes ?? "",
    drive_folder_url: over.url ?? "",
  };
}

const PAYABLE = { supplier: "Textile supplier", invoice_no: "INV-1", due_date: "2026-12-10", amount_pkr: "250000", status: "open", note: "" };

describe("readTreasuryForm", () => {
  it("keeps the weekly operating-cost figures and the schema version", () => {
    const r = readTreasuryForm(form(), CURRENT);
    if (!r.ok) throw new Error(r.error);
    expect(r.value.schema_version).toBe(1);
    expect(r.value.assumptions?.weekly_opex_pkr).toEqual({ "2026-12-01": 500000 });
    expect(r.value.assumptions?.notes).toBe("kept");
  });

  it("saves a payable row with its numbers and dates", () => {
    const r = readTreasuryForm(form({ payables: [PAYABLE] }), CURRENT);
    if (!r.ok) throw new Error(r.error);
    expect(r.value.payables).toEqual([{ supplier: "Textile supplier", invoice_no: "INV-1", due_date: "2026-12-10", amount_pkr: 250000, status: "open" }]);
  });

  it("drops a row where every box is blank", () => {
    const blank = { supplier: "", invoice_no: "", due_date: "", amount_pkr: "", status: "", note: "" };
    const r = readTreasuryForm(form({ payables: [PAYABLE, blank] }), CURRENT);
    if (!r.ok) throw new Error(r.error);
    expect(r.value.payables).toHaveLength(1);
  });

  it("names the row and field when a required box is empty", () => {
    const r = readTreasuryForm(form({ payables: [{ ...PAYABLE, supplier: "" }] }), CURRENT);
    expect(r).toEqual({ ok: false, error: "payables:1:supplier" });
  });

  it("refuses a bad date, a bad amount, or an unknown status", () => {
    expect(readTreasuryForm(form({ payables: [{ ...PAYABLE, due_date: "10 Dec" }] }), CURRENT)).toEqual({ ok: false, error: "payables:1:due_date" });
    expect(readTreasuryForm(form({ payables: [{ ...PAYABLE, amount_pkr: "2.5k" }] }), CURRENT)).toEqual({ ok: false, error: "payables:1:amount_pkr" });
    expect(readTreasuryForm(form({ payables: [{ ...PAYABLE, status: "maybe" }] }), CURRENT)).toEqual({ ok: false, error: "payables:1:status" });
  });

  it("accepts payables and receivables with their own statuses", () => {
    const pay = { supplier: "Fabric co", invoice_no: "INV-9", due_date: "2026-12-15", amount_pkr: "90000", status: "open", note: "" };
    const rec = { party: "Ocean Mall", invoice_no: "", due_date: "2026-12-20", amount_pkr: "120000", status: "received", note: "" };
    const r = readTreasuryForm(form({ payables: [pay], receivables: [rec] }), CURRENT);
    if (!r.ok) throw new Error(r.error);
    expect(r.value.payables?.[0].supplier).toBe("Fabric co");
    expect(r.value.receivables?.[0].status).toBe("received");
    expect(readTreasuryForm(form({ payables: [{ ...pay, status: "received" }] }), CURRENT)).toEqual({ ok: false, error: "payables:1:status" });
  });

  it("checks cash collection is a whole percentage from 0 to 100", () => {
    expect(readTreasuryForm(form({}, { pct: "101" }), CURRENT)).toEqual({ ok: false, error: "cash_collection_pct" });
    expect(readTreasuryForm(form({}, { pct: "80.5" }), CURRENT)).toEqual({ ok: false, error: "cash_collection_pct" });
    const r = readTreasuryForm(form({}, { pct: "75" }), CURRENT);
    if (!r.ok) throw new Error(r.error);
    expect(r.value.assumptions?.cash_collection_pct).toBe(75);
  });

  it("allows an empty drive link, and refuses a link that is not https", () => {
    const empty = readTreasuryForm(form({}, { url: "" }), CURRENT);
    expect(empty.ok).toBe(true);
    expect(readTreasuryForm(form({}, { url: "http://drive.example" }), CURRENT)).toEqual({ ok: false, error: "drive_folder_url" });
  });

  it("does not change the document it was given", () => {
    const before = JSON.stringify(CURRENT);
    readTreasuryForm(form({ payables: [PAYABLE] }, { pct: "10" }), CURRENT);
    expect(JSON.stringify(CURRENT)).toBe(before);
  });
});
