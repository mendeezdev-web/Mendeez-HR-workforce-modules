import { readAppConfig } from "@/lib/live/app-config";

/** the complaint book is authored state, read from the app_config row `complaints` */
const VIEWS = ["all", "open", "verdict", "call", "closed"] as const;

export const COMPLAINT_VIEWS = VIEWS;
export const COMPLAINT_LABEL: Record<(typeof VIEWS)[number], string> = {
  all: "All",
  open: "Open",
  verdict: "Waiting for a verdict",
  call: "Waiting for a call",
  closed: "Closed",
};

export type ComplaintRow = {
  id: string;
  serial: number;
  raised: string;
  bill: string;
  byHand: boolean;
  products: string;
  problem: string;
  customer: string;
  status: string;
  called: string;
  note: string;
};

type Raw = Record<string, unknown>;

function text(value: unknown, max = 160) {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

async function load(): Promise<Raw[]> {
  const file = await readAppConfig<{ complaints?: Raw[] }>("complaints");
  return Array.isArray(file?.complaints) ? file.complaints : [];
}

function products(row: Raw) {
  const items = Array.isArray(row.items) ? row.items : [];
  return items
    .map((item) => {
      if (!item || typeof item !== "object") return "";
      const line = item as Raw;
      const name = text(line.item || line.design, 80);
      const size = text(line.size, 20);
      return size ? `${name} ${size}` : name;
    })
    .filter(Boolean)
    .slice(0, 3)
    .join(", ");
}

function statusOf(row: Raw) {
  if (row.closed) return "Closed";
  if (row.verdict === "justified") return "Justified · waiting for the call";
  if (row.verdict === "unjustified") return "Not justified";
  if (row.status === "in_process") return "In process";
  return "Waiting for a verdict";
}

function calledOf(row: Raw) {
  if (!row.care_contacted) return "";
  if (row.care_satisfied === "yes") return "Called · happy";
  if (row.care_satisfied === "no") return "Called · not happy";
  return "Called · not settled";
}

function slim(row: Raw): ComplaintRow {
  const types = Array.isArray(row.types) ? row.types.map((item) => text(item, 40)).filter(Boolean) : [];
  const other = text(row.other_text, 160);
  return {
    id: text(row.id, 60) || String(row.serial || ""),
    serial: Number(row.serial) || 0,
    raised: text(row.raised_at, 10),
    bill: text(row.bill_no, 40),
    byHand: row.bill_found === false,
    products: products(row),
    problem: other && !types.includes(other) ? `${types.join(", ")}${types.length ? " · " : ""}${other}` : types.join(", "),
    customer: text(row.customer_name, 80),
    status: statusOf(row),
    called: calledOf(row),
    note: text(row.verdict_note, 200),
  };
}

export function complaintHref(code: string, view: string) {
  const params = new URLSearchParams();
  params.set("shop", code);
  if (view && view !== "all") params.set("view", view);
  return `/outlets/complaints?${params.toString()}`;
}

export async function getOutletComplaints(code: string, raw: { view?: string }) {
  const view = (VIEWS as readonly string[]).includes(raw.view || "") ? raw.view as (typeof VIEWS)[number] : "all";
  const mine = (await load()).filter((row) => text(row.store_code, 20) === code);
  const open = mine.filter((row) => !row.closed);
  const counts = {
    all: mine.length,
    open: open.length,
    verdict: mine.filter((row) => !row.verdict).length,
    call: mine.filter((row) => row.verdict && !row.care_contacted).length,
    closed: mine.filter((row) => row.closed).length,
  };
  const rows = mine
    .filter((row) => {
      if (view === "open") return !row.closed;
      if (view === "verdict") return !row.verdict;
      if (view === "call") return !!row.verdict && !row.care_contacted;
      if (view === "closed") return !!row.closed;
      return true;
    })
    .sort((a, b) => text(b.raised_at).localeCompare(text(a.raised_at)) || (Number(b.serial) || 0) - (Number(a.serial) || 0))
    .map(slim);
  return { view, counts, rows };
}
