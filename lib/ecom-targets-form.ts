// The e-com targets form: which fields it edits, and how a submitted form becomes the document.
// Plain data and pure functions, so the rules can be tested without a database.
//
// Only the fields listed in FIELD_GROUPS are changed. Everything else in the document (the weekly spend plans, the
// category overrides, the notes, the status text) is kept exactly as it was.

export type EcomTargets = Record<string, unknown>;

export type FieldDef = {
  path: string[];
  label: string;
  kind: "int" | "dec" | "text" | "check";
  min?: number;
  max?: number;
  hint?: string;
};

export const FIELD_GROUPS: { title: string; fields: FieldDef[] }[] = [
  {
    title: "This month",
    fields: [
      { path: ["sales_target_booked_pkr"], label: "Sales target, booked (PKR)", kind: "int", min: 0 },
      { path: ["spend_target_pkr"], label: "Marketing spend target (PKR)", kind: "int", min: 0 },
      { path: ["booked_mer_target"], label: "Booked MER target", kind: "dec", min: 0, max: 100 },
      { path: ["buffer_pct_over_breakeven"], label: "Buffer over breakeven (%)", kind: "int", min: 0, max: 100 },
      { path: ["returns", "cost_per_return_pkr"], label: "Cost per return (PKR)", kind: "int", min: 0, hint: "Used for the returns report. Replace the assumed figure with the real courier charge." },
      { path: ["new_customers", "month_target"], label: "New customers target", kind: "int", min: 0 },
    ],
  },
  {
    title: "Channel split (must add up to 100)",
    fields: [
      { path: ["channel_split_pct", "meta"], label: "Meta (%)", kind: "int", min: 0, max: 100 },
      { path: ["channel_split_pct", "snapchat"], label: "Snapchat (%)", kind: "int", min: 0, max: 100 },
      { path: ["channel_split_pct", "tiktok"], label: "TikTok (%)", kind: "int", min: 0, max: 100 },
      { path: ["channel_split_pct", "google"], label: "Google (%)", kind: "int", min: 0, max: 100 },
    ],
  },
  {
    title: "Return on ad spend by bucket (POAS)",
    fields: [
      { path: ["bucket_poas_targets", "harvest"], label: "Harvest (existing buyers)", kind: "dec", min: 0 },
      { path: ["bucket_poas_targets", "prospect"], label: "Prospect (new buyers)", kind: "dec", min: 0 },
    ],
  },
  {
    title: "Budget rules",
    fields: [
      { path: ["budget_rule", "step_pct"], label: "Budget step (%)", kind: "int", min: 0, max: 100 },
      { path: ["budget_rule", "learning_hours"], label: "Learning period (hours)", kind: "int", min: 0 },
      { path: ["budget_rule", "sample_floor_spend_30d_pkr"], label: "Minimum 30-day spend before judging (PKR)", kind: "int", min: 0 },
      { path: ["budget_rule", "momentum_off_days_into_sale"], label: "Days into a sale before momentum turns off", kind: "int", min: 0 },
      { path: ["budget_rule", "min_test_budget_per_day_pkr"], label: "Minimum test budget per day (PKR)", kind: "int", min: 0 },
    ],
  },
  {
    title: "Next month (switches on by itself from its month)",
    fields: [
      { path: ["next_month", "month"], label: "Month (YYYY-MM)", kind: "text", hint: "For example 2027-01." },
      { path: ["next_month", "sales_target_booked_pkr"], label: "Sales target, booked (PKR)", kind: "int", min: 0 },
      { path: ["next_month", "spend_target_pkr"], label: "Marketing spend target (PKR)", kind: "int", min: 0 },
      { path: ["next_month", "booked_mer_target"], label: "Booked MER target", kind: "dec", min: 0, max: 100 },
      { path: ["next_month", "marketing_ceiling_pkr"], label: "Marketing ceiling (PKR)", kind: "int", min: 0 },
      { path: ["next_month", "sms_budget_pkr"], label: "SMS budget (PKR)", kind: "int", min: 0 },
      { path: ["next_month", "spend_includes_sms"], label: "Spend target includes SMS", kind: "check" },
    ],
  },
];

export const ALL_FIELDS: FieldDef[] = FIELD_GROUPS.flatMap((g) => g.fields);

export const fieldName = (f: FieldDef) => f.path.join(".");

/** The value of a field in a document, as text for the form. Missing values read as empty. */
export function valueAt(doc: EcomTargets, path: string[]): string {
  let cur: unknown = doc;
  for (const key of path) {
    if (!cur || typeof cur !== "object") return "";
    cur = (cur as Record<string, unknown>)[key];
  }
  if (cur === null || cur === undefined) return "";
  if (typeof cur === "boolean") return cur ? "on" : "";
  return String(cur);
}

function parseField(text: string, f: FieldDef): number | string | boolean | null {
  const t = text.trim();
  if (f.kind === "check") return text === "on";
  if (f.kind === "text") return t === "" ? null : t;
  if (t === "") return null;
  const pattern = f.kind === "int" ? /^\d+$/ : /^\d+(\.\d{1,2})?$/;
  if (!pattern.test(t)) return null;
  const n = Number(t);
  if (!Number.isFinite(n)) return null;
  if (f.min !== undefined && n < f.min) return null;
  if (f.max !== undefined && n > f.max) return null;
  return n;
}

export type FormResult = { ok: true; value: EcomTargets } | { ok: false; error: string };

/**
 * Reads the submitted form into a new document. `current` is the stored document, which is copied, not changed.
 * Errors are short codes the page shows: "invalid:<field>", "channel" (split does not add to 100), "month"
 * (next month is not YYYY-MM).
 */
export function readEcomTargetsForm(form: Record<string, string>, current: EcomTargets): FormResult {
  const value = structuredClone(current) as Record<string, unknown>;
  for (const f of ALL_FIELDS) {
    const name = fieldName(f);
    const raw = form[name] ?? "";
    const parsed = parseField(raw, f);
    if (parsed === null && f.kind !== "check") {
      // An empty optional text field (the next month may be left blank) is kept as it was, not cleared.
      if (f.kind === "text") continue;
      return { ok: false, error: `invalid:${name}` };
    }
    let parent: Record<string, unknown> = value;
    for (const key of f.path.slice(0, -1)) {
      const next = parent[key];
      if (!next || typeof next !== "object") parent[key] = {};
      parent = parent[key] as Record<string, unknown>;
    }
    parent[f.path[f.path.length - 1]] = parsed;
  }

  const split = ["meta", "snapchat", "tiktok", "google"].reduce((s, k) => s + Number((value.channel_split_pct as Record<string, number>)[k] ?? 0), 0);
  if (split !== 100) return { ok: false, error: "channel" };

  const month = (value.next_month as Record<string, unknown> | undefined)?.month;
  if (month !== undefined && month !== null && !/^\d{4}-(0[1-9]|1[0-2])$/.test(String(month))) return { ok: false, error: "month" };

  return { ok: true, value };
}
