// The GST bridge. Shoaib's audited net sales are not the ledger's revenue: net sales = sale including GST − output GST (what
// was collected on sales) + input GST (the credit added back). Finance types the two GST figures for each month; the old
// dashboard kept them in data/gst_inputs.json and this document is the same shape, so the figures can be brought across.
// Pure: no I/O.
import type { AuditedMonth } from "@/lib/types";

export const GST_BRIDGE_KEY = "gst_bridge";

export type BridgeMonth = { output: number; input: number; updated_by?: string; updated_at?: string; source?: string };
export type BridgeDoc = { default_net_gst_ratio: number; months: Record<string, BridgeMonth> };

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : 0;
};

export function bridgeDoc(raw: unknown): BridgeDoc {
  const d = raw && typeof raw === "object" ? (raw as { default_net_gst_ratio?: unknown; months?: unknown }) : {};
  const months: Record<string, BridgeMonth> = {};
  if (d.months && typeof d.months === "object") {
    for (const [m, v] of Object.entries(d.months as Record<string, Record<string, unknown>>)) {
      if (!/^\d{4}-\d{2}$/.test(m) || !v || typeof v !== "object") continue;
      months[m] = { output: num(v.output), input: num(v.input), ...(v.updated_by ? { updated_by: String(v.updated_by) } : {}), ...(v.updated_at ? { updated_at: String(v.updated_at) } : {}), ...(v.source ? { source: String(v.source).slice(0, 80) } : {}) };
    }
  }
  const ratio = Number(d.default_net_gst_ratio);
  return { default_net_gst_ratio: Number.isFinite(ratio) && ratio > 0 && ratio < 0.3 ? ratio : 0.056, months };
}

export type SaveError = "month" | "money";

export function saveBridge(doc: BridgeDoc, month: string, output: unknown, input: unknown, by: string, at: string): { ok: true; doc: BridgeDoc } | { ok: false; error: SaveError } {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return { ok: false, error: "month" };
  // a box left blank is not a zero: it would be saved as a real figure and end the estimate
  const typed = (v: unknown) => { const t = String(v ?? "").replace(/[,\s]/g, ""); return t === "" ? NaN : Number(t); };
  const o = typed(output);
  const i = typed(input);
  if (!Number.isFinite(o) || !Number.isFinite(i) || o < 0 || i < 0) return { ok: false, error: "money" };
  return { ok: true, doc: { ...doc, months: { ...doc.months, [month]: { output: Math.round(o), input: Math.round(i), updated_by: by, updated_at: at, source: "typed on the dashboard" } } } };
}

/** Months in `incoming` that `doc` does not have yet; the rest are left as finance typed them. */
export function mergeOld(doc: BridgeDoc, incoming: BridgeDoc, by: string, at: string): { doc: BridgeDoc; added: string[] } {
  const added: string[] = [];
  const months = { ...doc.months };
  for (const [m, v] of Object.entries(incoming.months)) {
    if (months[m]) continue;
    months[m] = { ...v, updated_by: by, updated_at: at, source: v.source ? `old dashboard: ${v.source}` : "old dashboard" };
    added.push(m);
  }
  return { doc: { ...doc, months }, added: added.sort() };
}

export const nextMonth = (m: string) => (m.endsWith("-12") ? `${Number(m.slice(0, 4)) + 1}-01` : `${m.slice(0, 5)}${String(Number(m.slice(5)) + 1).padStart(2, "0")}`);

export type BridgeRow = {
  month: string;
  saleInclGst: number | null;
  output: number | null;
  input: number | null;
  /** sale incl GST − output + input, when all three are known */
  netSales: number | null;
  auditedNetSales: number | null;
  /** worked out minus the audited figure: should be about 0 */
  check: number | null;
  ledgerRevenue: number | null;
  /** ledger revenue minus audited net sales */
  ledgerGap: number | null;
  /** ledger revenue with 18% GST added: the CEO's first guess is that the ledger leaves GST out and the audited figure has it in */
  ledgerWithGst: number | null;
  /** ledger revenue with GST, minus audited net sales: close to 0 when that guess is right */
  gstGap: number | null;
  /** no audited accounts yet: the sale is GTech's own, not the audited one */
  open: boolean;
  /** open, and finance has not typed its GST: net sales are the sale less the saved share for GST */
  estimate: boolean;
};

export const GST_RATE = 0.18;

/**
 * One row per month that has audited accounts, typed GST or an open month's sales, newest first. `ledger` holds the revenue the
 * ledger shows for months it was read for; `openSales` holds GTech's sale including GST, used only for a month without accounts.
 */
export function bridgeRows(audited: AuditedMonth[], doc: BridgeDoc, ledger: Record<string, number>, openSales: Record<string, number> = {}): BridgeRow[] {
  const months = new Set([...audited.map((a) => a.month), ...Object.keys(doc.months), ...Object.keys(openSales)]);
  return [...months].sort().reverse().map((month) => {
    const a = audited.find((x) => x.month === month) ?? null;
    const g = doc.months[month] ?? null;
    const open = !a;
    const sale = a ? a.saleInclGst : openSales[month] ?? null;
    const estimate = open && !g && sale != null;
    const net = sale == null ? null : g ? sale - g.output + g.input : estimate ? Math.round(sale * (1 - doc.default_net_gst_ratio)) : null;
    const auditedNet = a?.netSales ?? null;
    const lr = ledger[month] ?? null;
    return { month, saleInclGst: sale, output: g ? g.output : null, input: g ? g.input : null, netSales: net, auditedNetSales: auditedNet, check: net != null && auditedNet != null ? net - auditedNet : null, ledgerRevenue: lr, ledgerGap: lr != null && auditedNet != null ? lr - auditedNet : null, ledgerWithGst: lr != null ? Math.round(lr * (1 + GST_RATE)) : null, gstGap: lr != null && auditedNet != null ? Math.round(lr * (1 + GST_RATE)) - auditedNet : null, open, estimate };
  });
}

export const SAVE_ERROR_TEXT: Record<SaveError, string> = {
  month: "That is not a month.",
  money: "Type both output GST and input GST: amounts of zero or more. Nothing was saved.",
};
