import { getPool, gtechBatch } from "@/lib/api/gtech";
import { loadShopNames } from "@/lib/live/retail-scope";

/**
 * Closed stock-transfer invoices - the port of finance-dashboard/tools/refresh_sti_closed.ps1, which
 * wrote data/sti_closed.json: every issued STI of the last 90 days that GTech has received, with the
 * full trail (who issued, which receipt, days in transit, pieces issued vs received) and the lines by
 * barcode. Several receipts of one STI are summed. Quantities only - no cost, no price.
 */

const LOOKBACK = 90;
const FRESH_MS = 5 * 60_000;

export type StiClosedLine = { barcode: string; design: string; item: string; colour: string; size: string; sent: number; got: number };
export type StiClosed = {
  issue_no: string;
  issue_date: string;
  from_code: string;
  from_name: string;
  to_code: string;
  to_name: string;
  issued_by: string;
  receive_no: string;
  receive_date: string;
  receipts: number;
  days: number | null;
  remarks: string;
  issued: number;
  received: number;
  lines: StiClosedLine[];
};

export type StiClosedFeed = { refreshed_at: string; lookback_days: number; items: StiClosed[] };

type Raw = Record<string, unknown>;

let cache: { at: number; feed: StiClosedFeed } | null = null;

function text(value: unknown, max = 200) {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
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

async function build(): Promise<StiClosedFeed> {
  await getPool();
  const names = await loadShopNames(await getPool());
  const [rows] = await gtechBatch(
    `;WITH iss AS (
  SELECT IssueNo, IssueDate, LocationFrm, LocationTo, UserId
  FROM tblTransferIssueDesignMst
  WHERE ISNULL(Cancel,0)<>1 AND IssueDate >= DATEADD(DAY,-${LOOKBACK},CAST(GETDATE() AS DATE)) ),
rc AS (
  SELECT ReceiveNo, LOWER(LTRIM(RTRIM(RefIssueNo))) refno, ReceiveDate, ISNULL(Description,'') remarks
  FROM tblTransferReceiveDesignMst WHERE RefIssueNo IS NOT NULL ),
hdr AS (
  SELECT i.IssueNo, i.IssueDate, i.LocationFrm, i.LocationTo, i.UserId,
         MIN(rc.ReceiveNo) ReceiveNo, MAX(rc.ReceiveDate) ReceiveDate, COUNT(*) receipts, MAX(rc.remarks) remarks
  FROM iss i JOIN rc ON rc.refno = LOWER(LTRIM(RTRIM(i.IssueNo)))
  GROUP BY i.IssueNo, i.IssueDate, i.LocationFrm, i.LocationTo, i.UserId ),
sent AS (
  SELECT IssueNo, Barcode, MAX(DesignNo) DesignNo, MAX(ItemName) ItemName, MAX(Color) Color, MAX(Sizes) Sizes, SUM(ISNULL(Qty,0)) qty
  FROM tblTransferIssueDesignDtl GROUP BY IssueNo, Barcode ),
recvd AS (
  SELECT rc.refno, d.Barcode, SUM(ISNULL(d.Qty,0)) qty
  FROM tblTransferReceiveDesignDtl d JOIN rc ON rc.ReceiveNo = d.ReceiveNo
  GROUP BY rc.refno, d.Barcode )
SELECT h.IssueNo AS issue_no, CONVERT(varchar(10),h.IssueDate,120) AS issue_date, h.LocationFrm AS frm, h.LocationTo AS dest,
       ISNULL(h.UserId,'') AS issued_by, h.ReceiveNo AS receive_no, CONVERT(varchar(10),h.ReceiveDate,120) AS receive_date,
       h.receipts, DATEDIFF(DAY,h.IssueDate,h.ReceiveDate) AS days, h.remarks,
       s.Barcode AS barcode, ISNULL(s.DesignNo,'') AS design, ISNULL(s.ItemName,'') AS item, ISNULL(s.Color,'') AS colour,
       ISNULL(s.Sizes,'') AS size, s.qty AS sent, ISNULL(r.qty,0) AS recv
FROM hdr h
JOIN sent s ON s.IssueNo = h.IssueNo
LEFT JOIN recvd r ON r.refno = LOWER(LTRIM(RTRIM(h.IssueNo))) AND r.Barcode = s.Barcode
ORDER BY h.ReceiveDate DESC, h.IssueNo, s.DesignNo, s.Sizes`,
    180_000,
  );

  const byIssue = new Map<string, StiClosed>();
  for (const raw of (rows || []) as Raw[]) {
    const no = text(raw.issue_no, 40);
    if (!no) continue;
    const fromCode = text(raw.frm, 20);
    const toCode = text(raw.dest, 20);
    let item = byIssue.get(no);
    if (!item) {
      item = {
        issue_no: no,
        issue_date: day(raw.issue_date),
        from_code: fromCode,
        from_name: names[fromCode] || fromCode,
        to_code: toCode,
        to_name: names[toCode] || toCode,
        issued_by: text(raw.issued_by, 40),
        receive_no: text(raw.receive_no, 30),
        receive_date: day(raw.receive_date),
        receipts: num(raw.receipts),
        days: raw.days == null || raw.days === "" ? null : num(raw.days),
        remarks: text(raw.remarks, 160),
        issued: 0,
        received: 0,
        lines: [],
      };
      byIssue.set(no, item);
    }
    const sent = num(raw.sent);
    const got = num(raw.recv);
    item.issued += sent;
    item.received += got;
    item.lines.push({
      barcode: text(raw.barcode, 30),
      design: text(raw.design, 40),
      item: text(raw.item, 120),
      colour: text(raw.colour, 40),
      size: text(raw.size, 20),
      sent,
      got,
    });
  }

  const iso = new Date(Date.now() + 5 * 3600 * 1000);
  return {
    refreshed_at: iso.toISOString().slice(0, 16).replace("T", " "),
    lookback_days: LOOKBACK,
    items: [...byIssue.values()].sort((a, b) => b.receive_date.localeCompare(a.receive_date) || b.issue_no.localeCompare(a.issue_no)),
  };
}

export async function getStiClosed(): Promise<StiClosedFeed> {
  if (!cache || Date.now() - cache.at >= FRESH_MS) cache = { at: Date.now(), feed: await build() };
  return cache.feed;
}
