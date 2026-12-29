// Purchase orders planning finished and approved once in GTech that still wait for the final approval: the list Ata signs
// off on /approvals. A port of finance-dashboard/tools/refresh_pending_pos.ps1, read live. Reads only; the release to the
// supplier is still done in GTech.
import { gtechRows } from "@/lib/api/gtech";
import { cached } from "@/lib/services/cache";

export type PendingPo = { po: string; date: string; ageDays: number; supplier: string; by: string; currency: string; pieces: number; designs: number; value: number };

const SQL = `
SELECT m.PoNo AS po, CONVERT(char(10), m.PoDate, 126) AS d, DATEDIFF(DAY, m.PoDate, GETDATE()) AS age,
  ISNULL(NULLIF(LTRIM(RTRIM(s.Name)), ''), m.Supplier) AS supplier, ISNULL(m.GeneratedBy, '') AS made_by,
  ISNULL(m.Currency, '') AS ccode, ISNULL(c.Name, '') AS cname,
  (SELECT SUM(CAST(x.TotalPcs AS float)) FROM tblPurOrdDesignDtl x WHERE x.PoNo = m.PoNo) AS pcs,
  (SELECT SUM(CAST(x.NetAmount AS float)) FROM tblPurOrdDesignDtl x WHERE x.PoNo = m.PoNo) AS net,
  (SELECT COUNT(DISTINCT x.DesignNo) FROM tblPurOrdDesignDtl x WHERE x.PoNo = m.PoNo) AS designs
FROM tblPurOrdDesignMst m
LEFT JOIN tblSupplier s ON s.Code = m.Supplier
LEFT JOIN tblCurrency c ON c.Code = m.Currency
WHERE ISNULL(m.Finalized, 0) = 1 AND ISNULL(m.FirstApproval, 0) = 1 AND ISNULL(m.SecondApproval, 0) = 0
  AND ISNULL(m.Cancel, 0) = 0 AND ISNULL(m.Closed, 0) = 0 AND m.PoDate >= DATEADD(DAY, -60, GETDATE())
ORDER BY m.PoDate DESC, m.PoNo DESC`;

const text = (v: unknown, max = 80) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

/** Currency is a code in GTech: 0002, or blank, is rupees. */
export function poCurrency(code: string, name: string): string {
  return code === "0002" || !code || name.toUpperCase() === "PAK RUPEES" ? "PKR" : name || code;
}

export async function getPendingPos(): Promise<PendingPo[]> {
  return cached("approvals:pending-pos", 120, async () =>
    (await gtechRows(SQL)).map((r) => ({
      po: text(r.po, 30),
      date: text(r.d, 10),
      ageDays: Number(r.age) || 0,
      supplier: text(r.supplier),
      by: text(r.made_by, 40).split("@")[0],
      currency: poCurrency(text(r.ccode), text(r.cname)),
      pieces: Math.round(Number(r.pcs) || 0),
      designs: Number(r.designs) || 0,
      value: Math.round(Number(r.net) || 0),
    })),
  );
}
