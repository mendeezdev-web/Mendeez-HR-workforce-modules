import { pktToday } from "@/lib/services/dates";
import { dbConfigured, getPool } from "@/lib/api/gtech";
import { cached, SERVE_STALE } from "@/lib/services/cache";
import { SHOPS, shopByCode } from "@/lib/shops";

const FRESH_MS = 60_000;
const LOOKBACK_DAYS = 365;
const LEDGER_DAYS = 120;
const LEDGER_CAP = 200;

export type MoveFlag = "stuck" | "watch" | "transit";

export type AirMove = {
  issue: string;
  date: string;
  age: number;
  fromCode: string;
  from: string;
  toCode: string;
  to: string;
  units: number;
  flag: MoveFlag;
};

export type ShopMove = {
  date: string;
  issue: string;
  dir: "in" | "out";
  otherCode: string;
  other: string;
  units: number;
};

export type MoveShop = {
  code: string;
  name: string;
  received: number;
  issued: number;
  transfers: number;
};

export type RetailMoves = {
  live: boolean;
  airSaved: string;
  ledgerSaved: string;
  air: AirMove[];
  counts: { stis: number; units: number; stuck: number; watch: number; transit: number; oldest: number };
  shops: MoveShop[];
  ledger: Record<string, ShopMove[]>;
  error: string;
};

function n(value: unknown) {
  const x = Number(value);
  return Number.isFinite(x) ? Math.round(x) : 0;
}

function text(value: unknown) {
  return String(value ?? "").trim();
}

function ageDays(date: string, today: string) {
  const issued = Date.parse(date.slice(0, 10) + "T00:00:00Z");
  const now = Date.parse(today + "T00:00:00Z");
  if (!Number.isFinite(issued) || !Number.isFinite(now)) return 0;
  return Math.max(0, Math.round((now - issued) / 86400000));
}

function flagOf(age: number): MoveFlag {
  if (age >= 15) return "stuck";
  if (age >= 4) return "watch";
  return "transit";
}

function placeName(code: string, fallback: string) {
  return shopByCode(code)?.name || fallback || code;
}

function countsOf(air: AirMove[]) {
  const counts = { stis: air.length, units: 0, stuck: 0, watch: 0, transit: 0, oldest: 0 };
  for (const row of air) {
    counts.units += row.units;
    counts[row.flag] += 1;
    if (row.age > counts.oldest) counts.oldest = row.age;
  }
  return counts;
}

function shopsOf(ledger: Record<string, ShopMove[]>) {
  return SHOPS.map((shop) => {
    const rows = ledger[shop.code] || [];
    let received = 0;
    let issued = 0;
    for (const row of rows) {
      if (row.dir === "in") received += row.units;
      else issued += row.units;
    }
    return { code: shop.code, name: shop.name, received, issued, transfers: rows.length };
  });
}

function pack(live: boolean, airSaved: string, ledgerSaved: string, air: AirMove[], ledger: Record<string, ShopMove[]>, error = ""): RetailMoves {
  return { live, airSaved, ledgerSaved, air, counts: countsOf(air), shops: shopsOf(ledger), ledger, error };
}

function ledgerFromRows(source: Record<string, unknown>) {
  const ledger: Record<string, ShopMove[]> = {};
  for (const shop of SHOPS) {
    const saved = source[shop.code];
    const items: unknown[] = Array.isArray(saved) ? saved : [];
    const rows: ShopMove[] = [];
    for (const item of items) {
      if (!item || typeof item !== "object") continue;
      const row = item as Record<string, unknown>;
      const dir = text(row.dir) === "in" ? "in" : text(row.dir) === "out" ? "out" : "";
      if (!dir) continue;
      const otherCode = text(row.other_code);
      rows.push({
        date: text(row.date || row.d).slice(0, 10),
        issue: text(row.issue),
        dir,
        otherCode,
        other: placeName(otherCode, text(row.other)),
        units: n(row.units),
      });
    }
    rows.sort((a, b) => b.date.localeCompare(a.date) || b.issue.localeCompare(a.issue));
    ledger[shop.code] = rows.slice(0, LEDGER_CAP);
  }
  return ledger;
}

async function loadLive(): Promise<RetailMoves> {
  const db = await getPool();
  const request = db.request();
  request.timeout = 120000;
  const batch = await request.query(`
    SELECT LocationCode AS code, ISNULL(BranchName, '') AS name FROM LocationBI;
    ;WITH recv AS (
      SELECT DISTINCT RefIssueNo FROM tblTransferReceiveDesignMst WHERE RefIssueNo IS NOT NULL
    )
    SELECT a.IssueNo AS issue_no, CONVERT(varchar(10), a.IssueDate, 120) AS issue_date,
      DATEDIFF(DAY, a.IssueDate, GETDATE()) AS age_days, a.LocationFrm AS frm, a.LocationTo AS dest,
      CAST(SUM(d.Qty) AS int) AS units
    FROM (
      SELECT m.IssueNo, m.IssueDate, m.LocationFrm, m.LocationTo
      FROM tblTransferIssueDesignMst m
      LEFT JOIN recv r ON r.RefIssueNo = m.IssueNo
      WHERE ISNULL(m.Cancel, 0) <> 1
        AND m.IssueDate >= DATEADD(DAY, -${LOOKBACK_DAYS}, CAST(GETDATE() AS DATE))
        AND r.RefIssueNo IS NULL
    ) a
    JOIN tblTransferIssueDesignDtl d ON d.IssueNo = a.IssueNo
    GROUP BY a.IssueNo, a.IssueDate, a.LocationFrm, a.LocationTo
    ORDER BY a.IssueDate ASC;
    SELECT t.IssueNo AS issue_no, CONVERT(char(10), t.IssueDate, 126) AS d,
      LTRIM(RTRIM(t.LocationFrm)) AS frm, LTRIM(RTRIM(t.LocationTo)) AS dest,
      CAST(SUM(t.Qty) AS int) AS units
    FROM TransferIssueBi t
    WHERE t.IssueDate >= DATEADD(DAY, -${LEDGER_DAYS}, CAST(GETDATE() AS DATE)) AND t.Qty > 0
    GROUP BY t.IssueNo, CONVERT(char(10), t.IssueDate, 126), LTRIM(RTRIM(t.LocationFrm)), LTRIM(RTRIM(t.LocationTo));
  `);
  const sets = (batch.recordsets || []) as Record<string, unknown>[][];
  const names = new Map<string, string>();
  for (const row of sets[0] || []) names.set(text(row.code), text(row.name));
  const named = (code: string) => placeName(code, names.get(code) || "");
  const air: AirMove[] = [];
  for (const row of sets[1] || []) {
    const date = text(row.issue_date).slice(0, 10);
    const fromCode = text(row.frm);
    const toCode = text(row.dest);
    const age = n(row.age_days);
    air.push({
      issue: text(row.issue_no),
      date,
      age,
      fromCode,
      from: named(fromCode),
      toCode,
      to: named(toCode),
      units: n(row.units),
      flag: flagOf(age),
    });
  }
  const grouped: Record<string, unknown> = {};
  for (const shop of SHOPS) grouped[shop.code] = [];
  for (const row of sets[2] || []) {
    const frm = text(row.frm);
    const dest = text(row.dest);
    const sides = [
      { loc: frm, dir: "out", other: dest },
      { loc: dest, dir: "in", other: frm },
    ];
    for (const side of sides) {
      if (!shopByCode(side.loc)) continue;
      const list = grouped[side.loc] as Record<string, unknown>[];
      list.push({ d: text(row.d), issue: text(row.issue_no), dir: side.dir, other_code: side.other, other: named(side.other), units: n(row.units) });
    }
  }
  return pack(true, "", "", air, ledgerFromRows(grouped));
}

export async function getRetailMoves(): Promise<RetailMoves> {
  return cached(`retail-moves:${pktToday()}`, FRESH_MS / 1000, build, SERVE_STALE);
}

async function build(): Promise<RetailMoves> {
  let data: RetailMoves;
  try {
    data = dbConfigured()
      ? await loadLive()
      : pack(false, "", "", [], {}, "The database login is not set.");
  } catch {
    data = pack(false, "", "", [], {}, dbConfigured() ? "The transfer list did not answer." : "The database login is not set.");
  }
  return data;
}

/** The moves board narrowed to some shops. An air transfer counts when either end is one of them. */
export function scopedMoves(data: RetailMoves, codes: string[]): RetailMoves {
  const inside = (code: string) => codes.includes(code);
  const air = data.air.filter((row) => inside(row.fromCode) || inside(row.toCode));
  const ledger: Record<string, ShopMove[]> = {};
  for (const code of codes) if (data.ledger[code]) ledger[code] = data.ledger[code];
  return { ...data, air, counts: countsOf(air), shops: data.shops.filter((shop) => inside(shop.code)), ledger };
}
