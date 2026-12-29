// Courier reconciliation: the live GTech side and the stored runs (rules: lib/finance/courier-recon.ts).
// GTech: e-com delivery challans (tblGoodsDeliveryMst, DCNo ONV..., SalesReturn = 0) and the returns posted against
// them (SalesReturn = 1), read-only, the same way lib/live/ecom-returns.ts and the old tools/refresh_courier.ps1 read
// them. The order value shown on a pending item is the challan's NetSales in GTech (the old page used the Shopify
// order value from its CN index, which this app does not have).
import { sqlText } from "@/lib/services/sql";
import { COURIER_RECON_FRESH_S, FEED_FROM } from "@/lib/constants";
import type { Clear, ClearAct, CompactRow, CourierCat, FileRow, OldRun, OldRunPlan, PendingItem, RunLine, RunListItem, RunMeta, RunResult, RunRow, RunSummary, Shipment } from "@/lib/types";
import { gtechRows } from "@/lib/api/gtech";
import { dbInsert, dbRpc, dbSelect, dbUpdate, eq } from "@/lib/api/db";
import { cached, invalidatePrefix } from "@/lib/services/cache";
import { pktToday } from "@/lib/services/dates";
import { oldJson } from "@/lib/live/old-dashboard";
import { fromOldRun, judgeAll, normCn, reconcileFile } from "@/lib/finance/courier-recon";
import { COURIER_LINKS_KEY, linkMap, linksDoc, type CnLinksDoc } from "@/lib/courier-links";
import { readAppConfig } from "@/lib/live/app-config";
import { readEvidence } from "@/lib/live/courier-statements";

const str = (v: unknown) => (v == null ? "" : String(v).trim());

/** Every e-com challan since FEED_FROM, with its posted return (matched by DC ref, then CN, then order no). */
export async function courierShipments(): Promise<Shipment[]> {
  return cached("courier:shipments", COURIER_RECON_FRESH_S, async () => {
    const ships = await gtechRows(`
SELECT d.DCNo AS dc, CONVERT(varchar(10), d.Dated, 23) AS dt, ISNULL(d.OrderNo,'') AS order_no, ISNULL(d.CourierName,'') AS courier,
  ISNULL(d.CNNumber,'') AS cn, ISNULL(d.Cancel,0) AS cancel, d.NetSales AS net
FROM tblGoodsDeliveryMst d
WHERE d.Dated >= ${sqlText(FEED_FROM)} AND ISNULL(d.SalesReturn,0) = 0 AND d.DCNo LIKE 'ONV%'
ORDER BY d.Dated, d.DCNo;`, 120_000);
    const rets = await gtechRows(`
SELECT r.DCNo AS ret_dc, CONVERT(varchar(10), r.Dated, 23) AS ret_date, ISNULL(r.OrderNo,'') AS order_no, ISNULL(r.RefInvNo,'') AS ref_dc, ISNULL(r.CNNumber,'') AS cn
FROM tblGoodsDeliveryMst r
WHERE r.Dated >= ${sqlText(FEED_FROM)} AND ISNULL(r.SalesReturn,0) = 1 AND r.DCNo LIKE 'ONV%'
ORDER BY r.Dated, r.DCNo;`, 120_000);
    const byDc = new Map<string, [string, string]>(), byCn = new Map<string, [string, string]>(), byOrder = new Map<string, [string, string]>();
    for (const r of rets) {
      const v: [string, string] = [str(r.ret_dc), str(r.ret_date)];
      const dc = str(r.ref_dc); if (dc && !byDc.has(dc)) byDc.set(dc, v);
      const cn = normCn(r.cn); if (cn && !byCn.has(cn)) byCn.set(cn, v);
      const o = str(r.order_no); if (o && !byOrder.has(o)) byOrder.set(o, v);
    }
    return ships.map((s) => {
      const dc = str(s.dc), cn = str(s.cn), order = str(s.order_no);
      const ret = byDc.get(dc) || (normCn(cn) ? byCn.get(normCn(cn)) : undefined) || (order ? byOrder.get(order) : undefined);
      return { dc, date: str(s.dt), order, cn, courier: str(s.courier), cancelled: Number(s.cancel) !== 0, ret_dc: ret?.[0] || "", ret_date: ret?.[1] || "", net: s.net == null ? null : Math.round(Number(s.net) || 0) };
    });
  }, { staleSeconds: 3_600, persist: true });
}

/** The oldest challan date the feed holds. */
export const feedStart = (shipments: Shipment[]) => shipments.reduce((m, sh) => (sh.date && (!m || sh.date < m) ? sh.date : m), "") || FEED_FROM;

export async function listRuns(): Promise<RunListItem[]> {
  const rows = await dbSelect<RunRow>("app_courier_runs", "select=id,courier,label,file_name,by_email,by_name,at,recheck_of,removed,summary&order=id.desc&limit=1000");
  const by = new Map<number, number>();
  for (const r of rows) if (r.recheck_of) by.set(r.recheck_of, r.id);
  return rows.map((r) => ({ ...r, rechecked_as: by.get(r.id) ?? null }));
}

export async function getRun(id: number): Promise<(RunRow & { result: RunResult }) | null> {
  const rows = await dbSelect<RunRow & { result: RunResult }>("app_courier_runs", `select=*&id=${eq(id)}`);
  return rows[0] || null;
}

const compactOf = (lines: RunLine[]) => lines.map((l) => [l.cn, l.order, l.cat, l.date, l.flag]);

/** Reconciles a file against today's GTech and saves it as the next run. */
export async function saveRun(courier: string, label: string, fileName: string, rows: FileRow[], by: string, byName: string, recheckOf: number | null, proposed = false) {
  const [shipments, links] = await Promise.all([courierShipments(), readLinks()]);
  // the feed starts at the oldest challan GTech holds (Feb 2025): a file row older than that is "not checked", not red
  const { summary, result } = reconcileFile(rows, courier, shipments, pktToday(), feedStart(shipments), linkMap(links));
  for (let attempt = 0; attempt < 3; attempt++) {
    const last = await dbSelect<{ id: number }>("app_courier_runs", "select=id&order=id.desc&limit=1");
    const id = (last[0]?.id || 0) + 1;
    try {
      await dbInsert("app_courier_runs", [{ id, courier, label: label.slice(0, 80), file_name: fileName.slice(0, 120), by_email: by, by_name: byName, at: new Date().toISOString(), recheck_of: recheckOf, removed: null, summary: proposed ? { ...summary, proposed: true } : summary, result, compact: compactOf(result.lines) }]);
      invalidatePrefix("courier:pending");
      return { id, summary };
    } catch (e) {
      if (/409|23505|duplicate key/i.test(e instanceof Error ? e.message : "")) continue;
      throw e;
    }
  }
  throw new Error("Could not allocate a run number. Try again.");
}

/** Finance takes a proposed run (a file E-com Ops uploaded) into the evidence. */
export async function acceptRun(id: number, by: string, byName: string) {
  const [row] = await dbSelect<{ summary: RunSummary }>("app_courier_runs", `select=summary&id=${eq(id)}&removed=is.null`);
  if (!row?.summary?.proposed) throw new Error("That run is not waiting to be accepted.");
  const rest: RunSummary = { ...row.summary, accepted: { by, name: byName, at: new Date().toISOString() } };
  delete rest.proposed;
  // the filter repeats "still proposed", so two people accepting at once cannot both be recorded
  const rows = await dbUpdate("app_courier_runs", `id=${eq(id)}&removed=is.null&summary->>proposed=eq.true`, { summary: rest });
  if (!rows.length) throw new Error("Someone accepted or removed that run a moment ago.");
  invalidatePrefix("courier:pending");
}

export async function removeRun(id: number, reason: string, by: string, byName: string) {
  const rows = await dbUpdate("app_courier_runs", `id=${eq(id)}&removed=is.null`, { removed: { by, name: byName, at: new Date().toISOString(), reason } });
  if (!rows.length) throw new Error("Run not found, or already removed");
  invalidatePrefix("courier:pending");
}

/** The saved second-CN links. A missing document or a failed read means no links, never a failed page. */
export async function readLinks(): Promise<CnLinksDoc> {
  try {
    return linksDoc(await readAppConfig(COURIER_LINKS_KEY));
  } catch {
    return linksDoc(null);
  }
}

export async function readClears(): Promise<Record<string, Clear>> {
  const rows = await dbSelect<{ key: string; doc: Clear }>("app_courier_clears", "select=key,doc&limit=20000");
  return Object.fromEntries(rows.map((r) => [r.key, r.doc]));
}
// ---- hand decisions, each saved with its record --------------------------------------------------------------------------
const NOT_READY = /PGRST202|42883|Could not find the function|42P01|PGRST205|Could not find the table/;
function recordFault(e: unknown): Error {
  const text = e instanceof Error ? e.message : "failed";
  console.warn("[courier-recon] hand-decision record failed:", text.slice(0, 160));
  return new Error(NOT_READY.test(text)
    ? "Nothing was changed: the record of hand decisions is not set up yet. The SQL file 0023_finance_guards.sql has to be run"
    : "Nothing was changed: the record of hand decisions could not be read or written. Try again in a minute");
}

/**
 * Makes hand decisions and records them in one database transaction: both happen or neither does. Returns the keys really
 * changed; a key that is missing was cleared, approved or re-opened by someone else since the screen was drawn.
 */
export async function applyClearActs(acts: ClearAct[]): Promise<Set<string>> {
  if (!acts.length) return new Set();
  try {
    return new Set(await dbRpc<string[]>("app_courier_clear_acts", { p_rows: acts }));
  } catch (e) {
    throw recordFault(e);
  } finally {
    // also after a failure: the answer may have been lost after the change was made
    invalidatePrefix("courier:pending");
  }
}

/** The items whose hand clear waited for approval at least once. Throws when the record cannot be read: a clear must not guess. */
export async function waitedKeys(keys: string[]): Promise<Set<string>> {
  const out = new Set<string>();
  try {
    // read even when no item needs it, so a clear is refused whenever the record is out of reach
    if (!keys.length) await dbSelect("app_courier_clear_log", "select=key&limit=1");
    for (let i = 0; i < keys.length; i += 100) {
      const list = `in.(${keys.slice(i, i + 100).map((k) => `"${encodeURIComponent(k.replace(/"/g, ""))}"`).join(",")})`;
      const rows = await dbSelect<{ key: string }>("app_courier_clear_log", `select=key&act=eq.clear&awaiting=is.true&key=${list}&order=id.asc`);
      for (const r of rows) out.add(r.key);
    }
  } catch (e) {
    throw recordFault(e);
  }
  return out;
}

/** The pending list now. `live` false when GTech could not be read: the flags saved with each run are used instead. */
export async function pendingItems(): Promise<{ items: PendingItem[]; live: boolean; error: string }> {
  return cached("courier:pending", 5 * 60, async () => {
    const runs: CompactRow[] = [];
    for (;;) {
      const batch = await dbSelect<CompactRow>("app_courier_runs", `select=id,courier,label,file_name,at,recheck_of,removed,compact,proposed:summary->proposed&order=id.asc&limit=5&offset=${runs.length}`);
      runs.push(...batch);
      if (batch.length < 5) break;
    }
    let shipments: Shipment[] | null = null;
    let error = "";
    try { shipments = await courierShipments(); } catch (e) { error = e instanceof Error ? e.message : "GTech could not be read"; }
    const [clears, links, evidence] = await Promise.all([readClears(), readLinks(), readEvidence()]);
    // a file E-com Ops sent in is not evidence until finance accepts it
    const input = runs.filter((r) => r.proposed !== true).map((r) => ({
      meta: { id: r.id, courier: r.courier, label: r.label, file_name: r.file_name, at: r.at, recheck_of: r.recheck_of, removed: !!r.removed } satisfies RunMeta,
      lines: (r.compact || []).map(([cn, order, cat, date, flag]) => ({ cn, order, cat, date, flag })),
    }));
    return { items: judgeAll(input, shipments, shipments ? feedStart(shipments) : "", pktToday(), clears, linkMap(links), evidence), live: !!shipments, error };
  });
}

/**
 * The courier's own word on each GTech challan: the status category in the latest saved file that lists the parcel
 * (by CN, else order no). Used by E-com Ops > Couriers for couriers with no live feed (blueEX, M&P).
 */
export async function fileStatusByChallan(): Promise<{ shipments: Shipment[]; cat: Map<string, CourierCat> }> {
  const [shipments, pending] = await Promise.all([courierShipments(), pendingItems()]);
  const cat = new Map<string, CourierCat>();
  for (const it of pending.items) if (it.gtech_dc) cat.set(it.gtech_dc, it.cat);
  return { shipments, cat };
}

// ---------------------------------------------------------------- runs saved by the old dashboard

/** The old dashboard's courier runs (data/app/courier_recon/index.json) against the runs kept here, by run number. */
export async function oldCourierPlan(): Promise<OldRunPlan[]> {
  const idx = await oldJson<{ runs?: (OldRun & { summary?: { rows?: number }; rechecked_as?: number })[] }>("data/app/courier_recon/index.json");
  if (!idx) throw new Error("The old dashboard has no courier runs (data/app/courier_recon/index.json is not there).");
  const here = new Map((await listRuns()).map((r) => [r.id, r]));
  const recheckOf = new Map<number, number>();
  for (const r of idx.runs || []) if (r.rechecked_as) recheckOf.set(Number(r.rechecked_as), Number(r.id));
  return (idx.runs || []).filter((r) => Number(r.id) > 0).map((r) => {
    const id = Number(r.id);
    const h = here.get(id);
    const state: OldRunPlan["state"] = !h ? "new" : h.label === String(r.label ?? "") && h.courier === String(r.courier ?? "") ? "here" : "conflict";
    return {
      id, courier: String(r.courier ?? ""), label: String(r.label ?? ""), file_name: String(r.file_name ?? ""), at: String(r.at ?? ""),
      rows: Number(r.summary?.rows) || 0, state, removed: !!r.removed, recheck_of: r.recheck_of ? Number(r.recheck_of) : recheckOf.get(id) ?? null,
    };
  }).sort((a, b) => a.id - b.id);
}

/** Copies the old runs not kept here yet, with their own numbers. The old file's lines are kept as judged then. */
export async function importOldRuns(ids: number[]) {
  const plan = new Map((await oldCourierPlan()).map((p) => [p.id, p]));
  let added = 0;
  const skipped: number[] = [];
  for (const id of ids) {
    const p = plan.get(id);
    if (!p || p.state !== "new") { skipped.push(id); continue; }
    const old = await oldJson<OldRun>(`data/app/courier_recon/run_${id}.json`);
    if (!old) { skipped.push(id); continue; }
    const idx = (await oldJson<{ runs?: OldRun[] }>("data/app/courier_recon/index.json"))?.runs?.find((r) => Number(r.id) === id);
    const { summary, result } = fromOldRun(old);
    const removed = idx?.removed || old.removed || null;
    await dbInsert("app_courier_runs", [{
      id, courier: p.courier || "Other", label: p.label.slice(0, 80), file_name: p.file_name.slice(0, 120), by_email: String(old.by ?? ""), by_name: String(old.by_name ?? ""),
      at: p.at || new Date().toISOString(), recheck_of: p.recheck_of, removed: removed ? { by: removed.by || "", name: removed.name || "", at: removed.at || "", reason: removed.reason || "" } : null,
      summary, result, compact: compactOf(result.lines),
    }]);
    added++;
  }
  if (added) invalidatePrefix("courier:pending");
  return { added, skipped };
}
