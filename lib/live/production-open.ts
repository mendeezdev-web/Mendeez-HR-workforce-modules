import { getProductionOrders } from "@/lib/live/production-orders";

const FRESH_MS = 60_000;
const STATUSES = ["", "open", "partly received", "overdue"] as const;

export const OPEN_STATUSES = STATUSES;
export const OPEN_STATUS_LABEL: Record<(typeof STATUSES)[number], string> = {
  "": "Open and partly received",
  open: "Nothing received",
  "partly received": "Partly received",
  overdue: "Overdue",
};

type Colour = { colour: string; ordered: number; received: number; left: number; sizes: string; note: string };
type Row = {
  po: string;
  date: string;
  supplier: string;
  articles: string;
  colours: Colour[];
  ordered: number;
  received: number;
  left: number;
  eta: string;
  overdue: boolean;
  status: string;
  remarks: string;
  last: string;
};

type Pack = { at: number; generated: string; rows: Row[] };
let cache: Pack | null = null;

function text(value: unknown, max = 120) {
  const raw = String(value ?? "").replace(/\s+/g, " ").trim();
  return raw.includes("@") ? "" : raw.slice(0, max);
}

function num(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n) : 0;
}

function pktToday() {
  return new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 10);
}

async function load(): Promise<Pack | null> {
  if (cache && Date.now() - cache.at < FRESH_MS) return cache;
  try {
    const data = await getProductionOrders();
    const today = pktToday();
    const rows: Row[] = [];
    for (const order of data.pos) {
      const names: string[] = [];
      const colours: Colour[] = [];
      for (const design of order.designs) {
        const name = text(design.design_desc, 80) || text(design.design_no, 40);
        if (name && !names.includes(name)) names.push(name);
        for (const colour of design.colours) {
          const sizes = colour.sizes
            .map((size) => `${text(size.size, 12)} ${num(size.qty)}`.trim())
            .filter((size) => size && !size.endsWith(" 0"));
          colours.push({
            colour: text(colour.color_name || colour.color, 40) || "—",
            ordered: num(colour.pcs),
            received: num(colour.received),
            left: num(colour.remaining),
            sizes: sizes.join(" · "),
            note: text(colour.comment, 80),
          });
        }
      }
      const eta = text(order.eta, 10);
      const status = text(order.status, 30);
      rows.push({
        po: text(order.po_no, 30),
        date: text(order.po_date, 10),
        supplier: text(order.supplier, 80),
        articles: names.slice(0, 3).join(", ") + (names.length > 3 ? ` +${names.length - 3} more` : ""),
        colours,
        ordered: num(order.ordered),
        received: num(order.received),
        left: num(order.remaining),
        eta,
        overdue: Boolean(eta) && eta < today && (status === "open" || status === "partly received"),
        status,
        remarks: text(order.description, 160),
        last: text(order.last_receipt, 10),
      });
    }
    cache = { at: Date.now(), generated: text(data.generated, 16), rows };
    return cache;
  } catch {
    return null;
  }
}

export function openHref(next: { status?: string; vendor?: string; q?: string }) {
  const params = new URLSearchParams();
  if (next.status) params.set("status", next.status);
  if (next.vendor) params.set("vendor", next.vendor);
  if (next.q) params.set("q", next.q);
  const query = params.toString();
  return query ? `/production?${query}` : "/production";
}

export async function getOpenOrders(raw: { status?: string; vendor?: string; q?: string }) {
  const status = (STATUSES as readonly string[]).includes(raw.status || "") ? String(raw.status || "") : "";
  const q = text(raw.q, 80).toLowerCase();
  const today = pktToday();
  const monthEnd = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 0)).toISOString().slice(0, 10);
  const empty = { status, vendor: "", q, generated: "", error: "", open: 0, left: 0, overdue: 0, overduePieces: 0, due: 0, vendors: [] as string[], rows: [] as Row[] };
  const pack = await load();
  if (!pack) return { ...empty, error: "GTech did not answer for the purchase orders." };
  const live = pack.rows.filter((row) => row.status === "open" || row.status === "partly received");
  const vendors = [...new Set(live.map((row) => row.supplier).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const vendor = vendors.includes(String(raw.vendor || "")) ? String(raw.vendor) : "";
  const rows = live.filter((row) => {
    if (vendor && row.supplier !== vendor) return false;
    if (status === "overdue") return row.overdue;
    if (status && row.status !== status) return false;
    if (!q) return true;
    return `${row.po} ${row.supplier} ${row.articles} ${row.remarks} ${row.colours.map((colour) => colour.colour).join(" ")}`.toLowerCase().includes(q);
  }).sort((a, b) => (a.eta || "9999").localeCompare(b.eta || "9999") || a.po.localeCompare(b.po));
  return {
    ...empty,
    vendor,
    generated: pack.generated,
    open: live.length,
    left: live.reduce((sum, row) => sum + row.left, 0),
    overdue: live.filter((row) => row.overdue).length,
    overduePieces: live.filter((row) => row.overdue).reduce((sum, row) => sum + row.left, 0),
    due: live.filter((row) => row.eta && row.eta <= monthEnd).reduce((sum, row) => sum + row.left, 0),
    vendors,
    rows,
  };
}
