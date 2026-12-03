import { getProductionOrders } from "@/lib/live/production-orders";

const FRESH_MS = 60_000;
const STAGES = ["", "awaiting first approval", "awaiting second approval", "approved"] as const;

export const APPROVAL_STAGES = STAGES;
export const APPROVAL_STAGE_LABEL: Record<(typeof STAGES)[number], string> = {
  "": "All stages",
  "awaiting first approval": "Awaiting first approval",
  "awaiting second approval": "Awaiting second approval",
  approved: "Approved",
};

type Stamp = { done: boolean; date: string; who: string };
type Row = {
  po: string;
  date: string;
  supplier: string;
  articles: string;
  pieces: number;
  received: number;
  by: string;
  approvedBy: string;
  first: Stamp;
  second: Stamp;
  finalized: boolean;
  overdue: boolean;
  stage: string;
  status: string;
};
type Pack = { at: number; generated: string; window: number; rows: Row[] };
let cache: Pack | null = null;

function text(value: unknown, max = 80) {
  const raw = String(value ?? "").replace(/\s+/g, " ").trim();
  return raw.includes("@") ? "" : raw.slice(0, max);
}

function num(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n) : 0;
}

function stamp(sent: { done: boolean; date: string; user: string } | undefined): Stamp {
  return { done: sent?.done === true, date: text(sent?.date, 10), who: text(sent?.user, 40) };
}

function articles(names: string[]) {
  const shown = names.slice(0, 3).join(", ");
  return names.length > 3 ? `${shown} +${names.length - 3} more` : shown;
}

async function load(): Promise<Pack | null> {
  if (cache && Date.now() - cache.at < FRESH_MS) return cache;
  try {
    const data = await getProductionOrders();
    const rows = data.pos
      .filter((order) => !order.cancel && text(order.status, 20) !== "cancelled")
      .map((order) => {
        const names: string[] = [];
        for (const design of order.designs) {
          const name = text(design.design_desc, 80) || text(design.design_no, 40);
          if (name && !names.includes(name)) names.push(name);
        }
        return {
          po: text(order.po_no, 30),
          date: text(order.po_date, 10),
          supplier: text(order.supplier, 80),
          articles: articles(names),
          pieces: num(order.ordered),
          received: num(order.received),
          by: text(order.generated_by, 40),
          first: stamp(order.first_approval),
          second: stamp(order.second_approval),
          approvedBy: stamp(order.second_approval).who || text(order.approved_by, 40),
          finalized: order.finalized === true,
          overdue: order.overdue === true,
          stage: text(order.approval, 40),
          status: text(order.status, 30),
        };
      })
      .sort((a, b) => b.date.localeCompare(a.date) || b.po.localeCompare(a.po));
    cache = { at: Date.now(), generated: text(data.generated, 20), window: num(data.window), rows };
    return cache;
  } catch {
    return null;
  }
}

export function approvalHref(stage: string) {
  const params = new URLSearchParams();
  params.set("view", "approval");
  if (stage) params.set("stage", stage);
  return `/production?${params.toString()}`;
}

export async function getProductionApproval(raw: { stage?: string }) {
  const pack = await load();
  const stage = (STAGES as readonly string[]).includes(raw.stage || "") ? String(raw.stage || "") : "";
  const rows = pack?.rows || [];
  return {
    error: pack ? "" : "GTech did not answer for the purchase orders.",
    generated: pack?.generated || "",
    window: pack?.window || 0,
    stage,
    first: rows.filter((row) => row.stage === "awaiting first approval").length,
    second: rows.filter((row) => row.stage === "awaiting second approval").length,
    approved: rows.filter((row) => row.stage === "approved").length,
    rows: stage ? rows.filter((row) => row.stage === stage) : rows,
  };
}

const RECEIPTS = ["", "received", "partly received", "open", "closed", "overdue"] as const;

export const APPROVED_RECEIPTS = RECEIPTS;
export const APPROVED_RECEIPT_LABEL: Record<(typeof RECEIPTS)[number], string> = {
  "": "All",
  received: "Received",
  "partly received": "Partly received",
  open: "Still open",
  closed: "Closed",
  overdue: "Overdue",
};

export function approvedHref(receipt: string) {
  const params = new URLSearchParams();
  params.set("view", "approved");
  if (receipt) params.set("receipt", receipt);
  return `/production?${params.toString()}`;
}

export async function getApprovedOrders(raw: { receipt?: string }) {
  const pack = await load();
  const receipt = (RECEIPTS as readonly string[]).includes(raw.receipt || "") ? String(raw.receipt || "") : "";
  const approved = (pack?.rows || []).filter((row) => row.stage === "approved");
  const rows = approved.filter((row) => {
    if (receipt === "overdue") return row.overdue;
    if (receipt) return row.status === receipt;
    return true;
  }).sort((a, b) => (b.second.date || b.date).localeCompare(a.second.date || a.date) || b.po.localeCompare(a.po));
  return {
    error: pack ? "" : "GTech did not answer for the purchase orders.",
    generated: pack?.generated || "",
    window: pack?.window || 0,
    receipt,
    orders: approved.length,
    pieces: approved.reduce((sum, row) => sum + row.pieces, 0),
    received: approved.reduce((sum, row) => sum + row.received, 0),
    rows,
  };
}
