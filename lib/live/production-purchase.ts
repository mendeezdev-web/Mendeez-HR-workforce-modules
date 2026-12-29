import { DECISIONS, FRESH_MS_1_MIN, STATES } from "@/lib/constants";
import type { Decision, LivePurchaseOrder, PoDecision, ProductionPurchasePack, ProductionPurchaseRow, PurchaseKind } from "@/lib/types";
import { person } from "@/lib/access";
import { allDecisions } from "@/lib/records/po-decisions";
import { getPurchaseOrderPack } from "@/lib/live/purchase-orders";

let cache: ProductionPurchasePack | null = null;

function text(value: unknown, max = 120) {
  const raw = String(value ?? "").replace(/\s+/g, " ").trim();
  return raw.includes("@") ? "" : raw.slice(0, max);
}

function num(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

function decisionFor(decisions: Record<string, PoDecision>, kind: PurchaseKind, po: string): Decision | null {
  const row = decisions[`${kind}|${po}`];
  if (!row) return null;
  if (row.status !== "approved" && row.status !== "on_hold" && row.status !== "rejected") return null;
  return { status: row.status, at: text(row.at, 16), note: text(row.note, 200), by: person(row.by)?.name || text(String(row.by || "").split("@")[0], 40) };
}

function mapRows(list: LivePurchaseOrder[]): ProductionPurchaseRow[] {
  return list.map((row) => {
    const lines = row.lines.map((line) => ({
      code: text(line.code, 40),
      name: text(line.name, 80),
      kind: text(line.type, 40),
      colour: text(line.colour, 40),
      size: text(line.size, 40),
      ordered: num(line.qty),
      received: num(line.received),
      left: num(line.balance),
      unit: text(line.uom, 20),
    }));
    const names: string[] = [];
    for (const line of lines) {
      const name = line.name || line.code;
      if (name && !names.includes(name)) names.push(name);
    }
    const shown = names.slice(0, 3).join(", ");
    const units = [...new Set(lines.map((line) => line.unit).filter(Boolean))];
    return {
      po: text(row.po_no, 30),
      date: text(row.po_date, 10),
      supplier: text(row.supplier, 80),
      department: text(row.department, 40),
      by: text(row.generated_by, 40),
      description: text(row.description, 160),
      items: names.length > 3 ? `${shown} +${names.length - 3} more` : shown,
      ordered: num(row.ordered),
      received: num(row.received),
      left: num(row.remaining),
      unit: units.length === 1 ? units[0] : "",
      eta: text(row.eta, 10),
      last: text(row.last_receipt, 10),
      status: text(row.status, 30),
      overdue: row.overdue === true,
      finalized: row.gtech.finalized === true,
      stage: text(row.gtech_approval, 40),
      approvedOn: row.gtech.second.done === true ? text(row.gtech.second.date, 10) : "",
      decision: null,
      lines,
    };
  });
}

async function load(): Promise<ProductionPurchasePack | null> {
  if (cache && Date.now() - cache.at < FRESH_MS_1_MIN) return cache;
  try {
    const data = await getPurchaseOrderPack();
    cache = {
      at: Date.now(),
      generated: text(data.generated, 20),
      window: num(data.window),
      fabric: mapRows(data.fabric),
      trims: mapRows(data.trims),
    };
    return cache;
  } catch {
    return null;
  }
}

export function purchaseHref(kind: PurchaseKind, next: { supplier?: string; state?: string; decision?: string; q?: string; line?: string }) {
  const params = new URLSearchParams();
  params.set("view", kind);
  if (next.supplier) params.set("supplier", next.supplier);
  if (next.state) params.set("state", next.state);
  if (next.decision) params.set("decision", next.decision);
  if (next.q) params.set("q", next.q);
  if (next.line) params.set("line", next.line);
  return `/production?${params.toString()}`;
}

export function fabricHref(next: { supplier?: string; state?: string; decision?: string; q?: string; line?: string }) {
  return purchaseHref("fabric", next);
}

export async function getPurchaseOrders(kind: PurchaseKind, raw: { supplier?: string; state?: string; decision?: string; q?: string; line?: string }) {
  const pack = await load();
  const decisions = await allDecisions();
  const rows = (pack?.[kind] || []).map((row) => ({ ...row, decision: decisionFor(decisions, kind, row.po) }));
  const supplier = rows.some((row) => row.supplier === raw.supplier) ? String(raw.supplier) : "";
  const state = (STATES as readonly string[]).includes(raw.state || "") ? String(raw.state || "") : "";
  const decision = (DECISIONS as readonly string[]).includes(raw.decision || "") ? String(raw.decision || "") : "";
  const q = text(raw.q, 60).toLowerCase();
  const openish = (row: ProductionPurchaseRow) => row.status === "open" || row.status === "partly received";
  const filtered = rows.filter((row) => {
    if (supplier && row.supplier !== supplier) return false;
    if (state === "openish" && !openish(row)) return false;
    if (state === "received" && row.status !== "received") return false;
    if (state === "overdue" && !row.overdue) return false;
    if (state === "cancelled" && row.status !== "cancelled" && row.status !== "closed") return false;
    if (decision === "none" && (row.decision || !openish(row))) return false;
    if (decision && decision !== "none" && row.decision?.status !== decision) return false;
    if (!q) return true;
    const hay = `${row.po} ${row.supplier} ${row.description} ${row.lines.map((line) => `${line.code} ${line.name} ${line.kind} ${line.colour} ${line.size}`).join(" ")}`.toLowerCase();
    return hay.includes(q);
  });
  return {
    error: pack ? "" : "GTech did not answer for the fabric and trims orders.",
    generated: pack?.generated || "",
    window: pack?.window || 0,
    supplier,
    state,
    decision,
    q,
    line: text(raw.line, 30),
    suppliers: [...new Set(rows.map((row) => row.supplier).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
    total: rows.length,
    open: rows.filter(openish).length,
    overdue: rows.filter((row) => row.overdue).length,
    awaiting: rows.filter((row) => !row.decision && openish(row)).length,
    approved: rows.filter((row) => row.decision?.status === "approved").length,
    rows: filtered,
  };
}

export function getFabricOrders(raw: { supplier?: string; state?: string; decision?: string; q?: string; line?: string }) {
  return getPurchaseOrders("fabric", raw);
}