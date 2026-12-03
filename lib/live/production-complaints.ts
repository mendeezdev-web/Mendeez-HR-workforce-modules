import { readAppConfig } from "@/lib/live/app-config";
import { SHOPS, shopByCode } from "@/lib/shops";

const SHOWS = ["all", "open", "verdict", "call", "closed"] as const;

export const COMPLAINT_SHOWS = SHOWS;
export const COMPLAINT_SHOW_LABEL: Record<(typeof SHOWS)[number], string> = {
  all: "All",
  open: "Open",
  verdict: "Waiting for a verdict",
  call: "Waiting for a call",
  closed: "Closed",
};

type Raw = Record<string, unknown>;
type Row = { id: string; raised: string; shop: string; shopCode: string; bill: string; products: string; problem: string; verdict: string; care: string; status: string; note: string };

function text(value: unknown, max = 160) {
  const raw = String(value ?? "").replace(/\s+/g, " ").trim();
  return raw.includes("@") ? "" : raw.slice(0, max);
}

async function load(): Promise<Raw[]> {
  const file = await readAppConfig<{ complaints?: Raw[] }>("complaints");
  return Array.isArray(file?.complaints) ? file.complaints : [];
}

function products(row: Raw) {
  const items = Array.isArray(row.items) ? row.items : [];
  return items.map((item) => {
    if (!item || typeof item !== "object") return text(item, 80);
    const line = item as Raw;
    const name = text(line.item || line.design || line.name, 80);
    const size = text(line.size, 20);
    return size ? `${name} ${size}` : name;
  }).filter(Boolean).slice(0, 4).join(", ");
}

function slim(row: Raw): Row {
  const code = text(row.store_code, 20);
  const types = Array.isArray(row.types) ? row.types.map((item) => text(item, 40)).filter(Boolean) : [];
  const other = text(row.other_text, 160);
  const verdict = row.verdict === "justified" ? "Justified" : row.verdict === "unjustified" ? "Not justified" : "";
  const care = row.care_contacted ? (row.care_satisfied === true || row.care_satisfied === "yes" ? "Called · satisfied" : row.care_satisfied === false || row.care_satisfied === "no" ? "Called · not satisfied" : "Called") : "Not yet";
  return {
    id: text(row.id, 40) || String(row.serial || ""),
    raised: text(row.raised_at, 10),
    shop: shopByCode(code)?.name || text(row.store_name, 60) || code,
    shopCode: code,
    bill: text(row.bill_no, 40),
    products: products(row),
    problem: other && !types.includes(other) ? `${types.join(", ")}${types.length ? " · " : ""}${other}` : types.join(", ") || text(row.remarks, 160),
    verdict,
    care,
    status: row.closed ? "Closed" : text(row.status, 20) === "in_process" ? "In process" : "Open",
    note: text(row.verdict_note, 200),
  };
}

export function complaintShowHref(next: { show?: string; shop?: string }) {
  const params = new URLSearchParams();
  params.set("view", "complaints");
  if (next.show && next.show !== "all") params.set("show", next.show);
  if (next.shop) params.set("shop", next.shop);
  return `/production?${params.toString()}`;
}

export async function getProductionComplaints(raw: { show?: string; shop?: string }) {
  const show = (SHOWS as readonly string[]).includes(raw.show || "") ? raw.show as (typeof SHOWS)[number] : "all";
  const shop = shopByCode(String(raw.shop || "")) ? String(raw.shop) : "";
  const rows = (await load()).map(slim).filter((row) => !shop || row.shopCode === shop);
  const open = rows.filter((row) => row.status !== "Closed");
  return {
    show,
    shop,
    shops: SHOPS,
    total: rows.length,
    open: open.length,
    verdict: rows.filter((row) => !row.verdict && row.status !== "Closed").length,
    call: rows.filter((row) => row.verdict && row.care === "Not yet" && row.status !== "Closed").length,
    closed: rows.filter((row) => row.status === "Closed").length,
    rows: rows.filter((row) => {
      if (show === "open") return row.status !== "Closed";
      if (show === "verdict") return !row.verdict && row.status !== "Closed";
      if (show === "call") return Boolean(row.verdict) && row.care === "Not yet" && row.status !== "Closed";
      if (show === "closed") return row.status === "Closed";
      return true;
    }).sort((a, b) => b.raised.localeCompare(a.raised) || b.id.localeCompare(a.id)),
  };
}
