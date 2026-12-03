import { getPool, gtechBatch } from "@/lib/api/gtech";
import { loadShopNames } from "@/lib/live/retail-scope";

/**
 * Transport feed - the port of finance-dashboard/tools/refresh_transport.ps1, which wrote
 * data/transport_moves.json: every non-courier gate pass of the last 120 days with the STIs it
 * carries and the shop receipt (STR) for each. Courier challans are e-com parcels and belong to the
 * courier recon. Also lists the STIs between factory, warehouse and shops that no gate pass names
 * (shops raise no gate passes, so that is the only trace of a shop-origin trip). Units only.
 */

const WINDOW_DAYS = 120;
const FRESH_MS = 5 * 60_000;
const COURIER_RX = /^(postex|post ex|m&p|mnp|m and p|blueex|blue ex|tcs|leopard|trax|daewoo|call ?courier|swyft)/i;
const INTERNAL_RX = /e-?commerce|ecom|defect|sampling|photoshoot|online/i;

export type TransportSti = {
  issue_no: string;
  issue_date: string;
  from: string;
  to: string;
  units: number;
  expected: string;
  received: string;
  receive_no: string;
  cancelled: boolean;
  status: string;
};

export type TransportMove = {
  gp_no: string;
  date: string;
  type: string;
  gptype: string;
  kind: string;
  carrier: string;
  carrier_code: string;
  vehicle: string;
  driver: string;
  remarks: string;
  client_code: string;
  client_name: string;
  destination: string;
  description: string;
  pcs: number;
  cartons: number;
  units: number;
  stis: TransportSti[];
  status: string;
  received_on: string;
  days: number;
  expected: string;
  by: string;
};

export type TransportLoose = { issue_no: string; issue_date: string; from: string; to: string; units: number; received: string; vehicle: string; driver: string };

export type TransportFeed = { generated: string; window_days: number; moves: TransportMove[]; stis_without_gatepass: TransportLoose[] };

type Raw = Record<string, unknown>;

let cache: { at: number; feed: TransportFeed } | null = null;

function text(value: unknown, max = 120) {
  return String(value ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function num(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n) : 0;
}

function day(value: unknown) {
  if (value == null || value === "") return "";
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).slice(0, 10);
}

function pktToday() {
  return new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 10);
}

async function build(): Promise<TransportFeed> {
  await getPool();
  const names = await loadShopNames(await getPool());
  const [gpRows, dtlRows, stiRows, strRows] = await gtechBatch(
    `SELECT m.GPNo, m.GPDate, m.Type, m.GPType, m.VehicleNo, m.Remarks, m.Courier, m.TrackingNo, m.UserID, m.EDDate, m.GPRefNo, s.Name carrier
FROM tblGatePassMst m LEFT JOIN tblSupplier s ON s.Code = m.Courier
WHERE m.GPDate >= DATEADD(DAY, -${WINDOW_DAYS}, CAST(GETDATE() AS DATE)) AND ISNULL(m.Type,'') <> 'DC'
ORDER BY m.GPDate DESC, m.GPNo DESC;

SELECT d.GPNo, d.RefNo, d.Description, d.Pcs, d.Cartons, d.Client, l.LocationName client_loc, s.Name client_sup
FROM tblGatePassDtl d JOIN tblGatePassMst m ON m.GPNo = d.GPNo
LEFT JOIN tblLocation l ON l.LocationCode = d.Client LEFT JOIN tblSupplier s ON s.Code = d.Client
WHERE m.GPDate >= DATEADD(DAY, -${WINDOW_DAYS}, CAST(GETDATE() AS DATE)) AND ISNULL(m.Type,'') <> 'DC';

SELECT i.IssueNo, i.IssueDate, i.LocationFrm frm, i.LocationTo tol, i.VehicleNo vehicle, i.Driver driver,
  i.ExpDlvDate, ISNULL(i.Cancel,0) cancel, ISNULL(u.units,0) units
FROM tblTransferIssueDesignMst i
LEFT JOIN (SELECT IssueNo, CAST(SUM(Qty) AS int) units FROM tblTransferIssueDesignDtl GROUP BY IssueNo) u ON u.IssueNo = i.IssueNo
WHERE i.IssueDate >= DATEADD(DAY, -(${WINDOW_DAYS} + 45), CAST(GETDATE() AS DATE));

SELECT RefIssueNo, MIN(ReceiveDate) received, MIN(ReceiveNo) receive_no
FROM tblTransferReceiveDesignMst
WHERE ReceiveDate >= DATEADD(DAY, -(${WINDOW_DAYS} + 45), CAST(GETDATE() AS DATE)) AND ISNULL(RefIssueNo,'') <> ''
GROUP BY RefIssueNo`,
    240_000,
  );

  const today = pktToday();
  const d30 = new Date(Date.parse(today + "T00:00:00Z") - 30 * 86400000).toISOString().slice(0, 10);
  const dWin = new Date(Date.parse(today + "T00:00:00Z") - WINDOW_DAYS * 86400000).toISOString().slice(0, 10);

  const place = (code: unknown) => {
    const key = text(code, 40);
    return names[key] || key;
  };

  const stiBy = new Map<string, Raw>();
  for (const row of (stiRows || []) as Raw[]) stiBy.set(text(row.IssueNo, 40), row);
  const strBy = new Map<string, Raw>();
  for (const row of (strRows || []) as Raw[]) strBy.set(text(row.RefIssueNo, 40), row);

  const dtlBy = new Map<string, Raw[]>();
  for (const row of (dtlRows || []) as Raw[]) {
    const key = text(row.GPNo, 40);
    const list = dtlBy.get(key) || [];
    list.push(row);
    dtlBy.set(key, list);
  }

  const referenced = new Set<string>();
  const moves: TransportMove[] = [];

  for (const g of (gpRows || []) as Raw[]) {
    const vehicle = text(g.VehicleNo, 40);
    const driver = text(g.TrackingNo, 40);
    const remarks = text(g.Remarks, 160);
    if (COURIER_RX.test(vehicle) || COURIER_RX.test(driver) || COURIER_RX.test(remarks)) continue; // courier parcels: the courier recon's business

    const gp = text(g.GPNo, 40);
    const date = day(g.GPDate);
    const type = text(g.Type, 40);
    let pcs = 0;
    let cartons = 0;
    let clientCode = "";
    let clientName = "";
    let prodRef = false;
    const stis: TransportSti[] = [];
    const descr = new Set<string>();
    const clientNames: string[] = [];

    for (const d of dtlBy.get(gp) || []) {
      pcs += num(d.Pcs);
      cartons += num(d.Cartons);
      const ref = text(d.RefNo, 40);
      const description = text(d.Description, 160);
      if (description) descr.add(description);
      const client = text(d.Client, 40);
      if (client) {
        const name = text(d.client_loc, 80) || text(d.client_sup, 80);
        if (!clientCode) {
          clientCode = client;
          clientName = name;
        }
        if (name && !clientNames.includes(name)) clientNames.push(name);
      }
      if (/^(ISP|IFC|RFS)-/.test(ref)) prodRef = true;
      if (/^STI/.test(ref)) {
        referenced.add(ref);
        const x = stiBy.get(ref);
        const r = strBy.get(ref);
        const received = r ? day(r.received) : "";
        const cancelled = x ? Number(x.cancel) !== 0 : false;
        stis.push({
          issue_no: ref,
          issue_date: x ? day(x.IssueDate) : "",
          from: x ? place(x.frm) : "",
          to: x ? place(x.tol) : "",
          units: x ? num(x.units) : 0,
          expected: x ? day(x.ExpDlvDate) : "",
          received,
          receive_no: r ? text(r.receive_no, 30) : "",
          cancelled,
          status: cancelled ? "cancelled" : received ? "received" : "in transit",
        });
      }
    }

    const live = stis.filter((row) => row.status !== "cancelled");
    const units = live.reduce((sum, row) => sum + row.units, 0);
    const recd = live.filter((row) => row.status === "received").length;

    const carrier = text(g.carrier, 60);
    const carrierCode = text(g.Courier, 40);
    let dest = clientName;
    if (clientNames.length > 1) dest = clientNames.join(" / ");
    if (!dest && carrierCode.startsWith("S-") && carrier && carrier !== "Retail shop transfer") dest = carrier;
    if (!dest && live.length) dest = live[0].to;
    if (!dest) dest = remarks.slice(0, 60).trim();

    let kind = "manual";
    if (live.length > 0 || type === "Transfer") kind = "shop";
    if (["Cutting", "Product", "Fabric Return"].includes(type) || prodRef || clientCode.startsWith("S-")) kind = "production";

    let status = "dispatched";
    let receivedOn = "";
    if (live.length > 0) {
      if (recd === live.length) {
        status = "received";
        receivedOn = live.map((row) => row.received).sort().slice(-1)[0] || "";
      } else if (recd > 0) status = "partly received";
      else status = "in transit";
    }

    let days = 0;
    const end = receivedOn || today;
    const span = Math.round((Date.parse(end + "T00:00:00Z") - Date.parse(date + "T00:00:00Z")) / 86400000);
    if (Number.isFinite(span)) days = Math.max(0, span);

    moves.push({
      gp_no: gp,
      date,
      type,
      gptype: text(g.GPType, 40),
      kind,
      carrier,
      carrier_code: carrierCode,
      vehicle,
      driver,
      remarks,
      client_code: clientCode,
      client_name: clientName,
      destination: dest,
      description: [...descr].join("; "),
      pcs,
      cartons,
      units,
      stis,
      status,
      received_on: receivedOn,
      days,
      expected: day(g.EDDate),
      by: text(g.UserID, 40),
    });
  }

  /* ---- STIs that travelled without any gate pass naming them ---- */
  const loose: TransportLoose[] = [];
  for (const x of (stiRows || []) as Raw[]) {
    const no = text(x.IssueNo, 40);
    if (!no || referenced.has(no) || Number(x.cancel) !== 0) continue;
    const issueDate = day(x.IssueDate);
    if (issueDate < dWin) continue;
    const from = place(x.frm);
    const to = place(x.tol);
    if (INTERNAL_RX.test(from) || INTERNAL_RX.test(to) || from === to) continue;
    const r = strBy.get(no);
    loose.push({
      issue_no: no,
      issue_date: issueDate,
      from,
      to,
      units: num(x.units),
      received: r ? day(r.received) : "",
      vehicle: text(x.vehicle, 40),
      driver: text(x.driver, 40),
    });
  }
  loose.sort((a, b) => b.issue_date.localeCompare(a.issue_date));

  const iso = new Date(Date.now() + 5 * 3600 * 1000);
  return {
    generated: iso.toISOString().slice(0, 16).replace("T", " "),
    window_days: WINDOW_DAYS,
    moves,
    stis_without_gatepass: loose,
  };
}

export async function getTransportFeed(): Promise<TransportFeed> {
  if (!cache || Date.now() - cache.at >= FRESH_MS) cache = { at: Date.now(), feed: await build() };
  return cache.feed;
}
