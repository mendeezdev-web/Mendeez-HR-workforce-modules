import { cached, TTL } from "@/lib/services/cache";

type Queryable = {
  request: () => {
    query: (sql: string) => Promise<{ recordset?: { code?: unknown; name?: unknown }[] }>;
  };
};

export const NON_RETAIL = new Set([
  "TWH INVENTORY",
  "SAMPLING",
  "PHOTOSHOOT",
  "EXHIBITION",
  "FACTORY",
  "DEFECT STOCK",
  "E-COMMERCE",
]);

/** shop codes and names change rarely, so one read per hour is plenty (a config-class TTL) */
export async function loadShopNames(db: Queryable): Promise<Record<string, string>> {
  return cached("retail:shop-names", TTL.config, async () => {
    const locs = await db.request().query("SELECT LocationCode AS code, BranchName AS name FROM LocationBI");
    const names: Record<string, string> = {};
    for (const row of locs.recordset || []) {
      const code = String(row.code || "").trim();
      const name = String(row.name || "").trim();
      if (code) names[code] = name;
    }
    return names;
  });
}

export function retailExclusion(names: Record<string, string>) {
  const codes = ["00100010019"];
  for (const [code, name] of Object.entries(names)) {
    if (NON_RETAIL.has(name.toUpperCase()) && code !== "00100010019") codes.push(code);
  }
  const inList = codes
    .filter((c) => /^\d{5,20}$/.test(c))
    .map((c) => `'${c}'`)
    .join(",");
  return (
    (inList ? ` AND s.Location NOT IN (${inList})` : "") +
    " AND s.BillNo NOT IN (SELECT BillNo FROM tblPosMst WHERE Description LIKE 'Sales From GiftKarte%')"
  );
}
