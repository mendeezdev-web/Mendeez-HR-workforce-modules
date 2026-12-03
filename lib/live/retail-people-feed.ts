import { getPool, gtechBatch } from "@/lib/api/gtech";
import { SHOPS } from "@/lib/shops";

/**
 * Live retail people feed - the port of finance-dashboard/tools/refresh_retail_people.ps1, which wrote
 * data/retail_people.json.
 *
 * Every person the roster may need to place:
 *  (a) everyone who billed at the nine shops in the window (names from tblSalesman), and
 *  (b) every ACTIVE salesman whose home shop (tblSalesman.SalesManLocation) is one of the nine, even
 *      with no bills yet - managers have no personal target, so targets.json never lists them. Without
 *      (b) a newly added manager simply cannot be picked ("the complete names of all managers are not
 *      showing").
 *
 * Fields: code, name, bills, net, last_sold (null if never), active (1/0), home (shop code), designation.
 */

const WINDOW_DAYS = 180;
/** The salesman master changes rarely and the window is half a year wide, so a minute is plenty. */
const FRESH_MS = 60_000;

export type RetailPerson = {
  code: string;
  name: string;
  bills: number;
  net: number;
  last_sold: string | null;
  active: number;
  home: string;
  designation: string;
};

export type RetailPeopleFeed = {
  generated: string;
  window_days: number;
  people: RetailPerson[];
};

let cache: { at: number; data: RetailPeopleFeed } | null = null;

function pktStamp() {
  return new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 16).replace("T", " ");
}

function text(value: unknown) {
  return String(value ?? "").trim();
}

function day(value: unknown) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(String(value));
  if (Number.isNaN(date.getTime())) return null;
  // BillDate comes back as a local (PKT) wall clock from the driver; keep the calendar day as stored.
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

async function load(): Promise<RetailPeopleFeed> {
  await getPool();
  const codes = SHOPS.map((shop) => `'${shop.code}'`).join(",");
  const [sold, master] = await gtechBatch(
    `
SELECT LTRIM(RTRIM(s.SalesPerson)) AS code, COUNT(DISTINCT s.BillNo) AS bills,
  CAST(SUM(s.NetSale) AS float) AS net, MAX(s.BillDate) AS last_sold
FROM SalesBI s
WHERE s.BillDate >= DATEADD(day,-${WINDOW_DAYS},GETDATE()) AND s.Location IN (${codes})
  AND s.SalesPerson IS NOT NULL AND LTRIM(RTRIM(s.SalesPerson)) <> ''
GROUP BY LTRIM(RTRIM(s.SalesPerson));

SELECT LTRIM(RTRIM(Code)) AS code, LTRIM(RTRIM(Name)) AS name, CAST(ISNULL(active,0) AS int) AS active,
  LTRIM(RTRIM(ISNULL(SalesManLocation,''))) AS home, LTRIM(RTRIM(ISNULL(Designation,''))) AS designation
FROM tblSalesman;
`,
    120_000,
  );

  const masters = new Map<string, { name: string; active: number; home: string; designation: string }>();
  for (const row of master || []) {
    const code = text(row.code);
    if (!code) continue;
    masters.set(code, {
      name: text(row.name),
      active: Number(row.active) || 0,
      home: text(row.home),
      designation: text(row.designation),
    });
  }

  const shops = new Set<string>(SHOPS.map((shop) => shop.code));
  const people: RetailPerson[] = [];
  const seen = new Set<string>();

  for (const row of sold || []) {
    const code = text(row.code);
    if (!code) continue;
    const person = masters.get(code);
    seen.add(code);
    people.push({
      code,
      name: person?.name || "",
      bills: Number(row.bills) || 0,
      net: Math.round(Number(row.net) || 0),
      last_sold: day(row.last_sold),
      active: person?.active || 0,
      home: person?.home || "",
      designation: person?.designation || "",
    });
  }
  // active people at the nine shops who have not billed in the window - the newly added managers
  for (const [code, person] of masters) {
    if (seen.has(code) || person.active !== 1 || !shops.has(person.home)) continue;
    people.push({ code, name: person.name, bills: 0, net: 0, last_sold: null, active: 1, home: person.home, designation: person.designation });
  }

  people.sort((a, b) => b.net - a.net || b.code.localeCompare(a.code));
  return { generated: pktStamp(), window_days: WINDOW_DAYS, people };
}

export async function getRetailPeople(): Promise<RetailPeopleFeed> {
  if (cache && Date.now() - cache.at < FRESH_MS) return cache.data;
  const data = await load();
  cache = { at: Date.now(), data };
  return data;
}
