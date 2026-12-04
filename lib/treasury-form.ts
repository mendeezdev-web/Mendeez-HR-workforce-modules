// The treasury form: cheques, payables and receivables, plus the cash collection assumption and the notes.
// Stored in app_treasury (id 'treasury'). Plain data and pure functions.
//
// Item fields are a proposal: the old treasury document has no records yet, so these fields are the ones the treasury
// team tracks. Confirm them before the first real entries.
//
// Only the fields on this form change. Other keys in the document (the weekly operating-cost figures, the schema
// version, the audit stamps) are kept exactly as they are.

export type TreasuryItem = Record<string, string | number>;
export type TreasuryDoc = Record<string, unknown> & {
  cheques?: TreasuryItem[];
  payables?: TreasuryItem[];
  receivables?: TreasuryItem[];
  notes?: string;
  drive_folder_url?: string;
  assumptions?: Record<string, unknown> & { cash_collection_pct?: number };
};

type FieldDef = { name: string; label: string; kind: "text" | "int" | "date" | "enum"; required?: boolean; options?: string[] };

export const LISTS: Record<"cheques" | "payables" | "receivables", { title: string; fields: FieldDef[] }> = {
  cheques: {
    title: "Cheques",
    fields: [
      { name: "no", label: "Cheque no.", kind: "text", required: true },
      { name: "bank", label: "Bank", kind: "text" },
      { name: "party", label: "Payee or customer", kind: "text", required: true },
      { name: "date", label: "Cheque date", kind: "date", required: true },
      { name: "amount_pkr", label: "Amount (PKR)", kind: "int", required: true },
      { name: "status", label: "Status", kind: "enum", required: true, options: ["issued", "cleared", "bounced", "cancelled"] },
      { name: "note", label: "Note", kind: "text" },
    ],
  },
  payables: {
    title: "Payables (what we owe)",
    fields: [
      { name: "supplier", label: "Supplier", kind: "text", required: true },
      { name: "invoice_no", label: "Invoice no.", kind: "text" },
      { name: "due_date", label: "Due date", kind: "date", required: true },
      { name: "amount_pkr", label: "Amount (PKR)", kind: "int", required: true },
      { name: "status", label: "Status", kind: "enum", required: true, options: ["open", "paid"] },
      { name: "note", label: "Note", kind: "text" },
    ],
  },
  receivables: {
    title: "Receivables (what is owed to us)",
    fields: [
      { name: "party", label: "Customer or agency", kind: "text", required: true },
      { name: "invoice_no", label: "Invoice no.", kind: "text" },
      { name: "due_date", label: "Due date", kind: "date", required: true },
      { name: "amount_pkr", label: "Amount (PKR)", kind: "int", required: true },
      { name: "status", label: "Status", kind: "enum", required: true, options: ["open", "received"] },
      { name: "note", label: "Note", kind: "text" },
    ],
  },
};

export const MAX_TREASURY_ROWS = 100;
export const TREASURY_ERROR_TEXT = {
  changed: "Someone saved the treasury register after you opened the form. Nothing was saved. Reload the page and apply your change again.",
  save: "The save failed. Nothing was changed. Check that Supabase is reachable and try again.",
};

export type TreasuryResult = { ok: true; value: TreasuryDoc } | { ok: false; error: string };

function validDate(s: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + "T00:00:00Z"));
}

/**
 * Reads the submitted register into a new document. `get(name)` returns the repeated values of a form field, one per
 * row. A row with every box blank is dropped. Errors name the list, the row number and the field, for example
 * "cheques:2:amount_pkr", or "cheques:max", "cash_collection_pct", "drive_folder_url".
 */
export function readTreasuryForm(
  input: { get: (name: string) => string[]; cash_collection_pct: string; notes: string; drive_folder_url: string },
  current: TreasuryDoc,
): TreasuryResult {
  const doc = structuredClone(current) as TreasuryDoc;

  for (const listKey of Object.keys(LISTS) as (keyof typeof LISTS)[]) {
    const list = LISTS[listKey];
    const n = Math.max(0, ...list.fields.map((f) => input.get(`${listKey}.${f.name}`).length));
    const items: TreasuryItem[] = [];
    for (let i = 0; i < n; i++) {
      const values = Object.fromEntries(list.fields.map((f) => [f.name, (input.get(`${listKey}.${f.name}`)[i] ?? "").trim()]));
      if (Object.values(values).every((v) => v === "")) continue;
      if (items.length >= MAX_TREASURY_ROWS) return { ok: false, error: `${listKey}:max` };
      const item: TreasuryItem = {};
      for (const f of list.fields) {
        const v = values[f.name];
        if (v === "") {
          if (f.required) return { ok: false, error: `${listKey}:${i + 1}:${f.name}` };
          continue;
        }
        if (f.kind === "int") {
          if (!/^\d{1,12}$/.test(v)) return { ok: false, error: `${listKey}:${i + 1}:${f.name}` };
          item[f.name] = Number(v);
        } else if (f.kind === "date") {
          if (!validDate(v)) return { ok: false, error: `${listKey}:${i + 1}:${f.name}` };
          item[f.name] = v;
        } else if (f.kind === "enum") {
          if (!f.options?.includes(v)) return { ok: false, error: `${listKey}:${i + 1}:${f.name}` };
          item[f.name] = v;
        } else {
          item[f.name] = v;
        }
      }
      items.push(item);
    }
    doc[listKey] = items;
  }

  const pct = input.cash_collection_pct.trim();
  if (!/^\d{1,3}$/.test(pct) || Number(pct) > 100) return { ok: false, error: "cash_collection_pct" };
  doc.assumptions = { ...(doc.assumptions ?? {}), cash_collection_pct: Number(pct) };

  doc.notes = input.notes.trim().slice(0, 4000);

  const url = input.drive_folder_url.trim();
  if (url !== "" && !/^https:\/\/\S+$/.test(url)) return { ok: false, error: "drive_folder_url" };
  doc.drive_folder_url = url;

  return { ok: true, value: doc };
}

export function treasuryErrorText(code: string | undefined): string {
  if (!code) return "";
  if (code === "changed" || code === "save") return TREASURY_ERROR_TEXT[code];
  if (code === "cash_collection_pct") return "Cash collection must be a whole number from 0 to 100.";
  if (code === "drive_folder_url") return "The folder link must start with https:// and contain no spaces.";
  const [list, row, field] = code.split(":");
  if (row === "max") return `At most ${MAX_TREASURY_ROWS} rows in ${LISTS[list as keyof typeof LISTS]?.title ?? list}.`;
  const label = LISTS[list as keyof typeof LISTS]?.fields.find((f) => f.name === field)?.label ?? field;
  return `${LISTS[list as keyof typeof LISTS]?.title ?? list}, row ${row}: check ${label}. Nothing was saved.`;
}
