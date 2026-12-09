import { FRESH_MS_1_MIN, PRODUCTION_APPROVAL_RECEIPTS, PRODUCTION_APPROVAL_STAGES } from "@/lib/constants";
import type { ProductionApprovalPack, Stamp } from "@/lib/types";
import { getProductionOrders } from "@/lib/live/production-orders";

let cache: ProductionApprovalPack | null = null;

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

async function load(): Promise<ProductionApprovalPack | null> {
  if (cache && Date.now() - cache.at < FRESH_MS_1_MIN) return cache;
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
  const stage = (PRODUCTION_APPROVAL_STAGES as readonly string[]).includes(raw.stage || "") ? String(raw.stage || "") : "";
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

export function approvedHref(receipt: string) {
  const params = new URLSearchParams();
  params.set("view", "approved");
  if (receipt) params.set("receipt", receipt);
  return `/production?${params.toString()}`;
}

export async function getApprovedOrders(raw: { receipt?: string }) {
  const pack = await load();
  const receipt = (PRODUCTION_APPROVAL_RECEIPTS as readonly string[]).includes(raw.receipt || "") ? String(raw.receipt || "") : "";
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
