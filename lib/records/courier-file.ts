import { dbDelete, dbInsert, dbSelect } from "@/lib/api/db";

export type CourierRow = { cn: string; status: string; order: string; kind: string };

type DbRow = { cn: string; status: string; order_ref: string; kind: string };

const PAGE = 1000;
// PostgREST caps each response, so keep asking for the next page until one comes back empty.
async function allRows<T>(table: string, query: string): Promise<T[]> {
  const out: T[] = [];
  for (;;) {
    const rows = await dbSelect<T>(table, `${query}&limit=${PAGE}&offset=${out.length}`);
    if (!rows.length) return out;
    out.push(...rows);
  }
}

export function statusKind(raw: string) {
  const t = raw.toLowerCase();
  if (/cancel|void|unbooked/.test(t)) return "Cancelled";
  if (/return|rto|refus/.test(t)) return "Returned";
  if (/deliver|complete/.test(t) && !/un-?deliver|not deliver/.test(t)) return "Delivered";
  if (/transit|attempt|picked|hub|booked|dispatch/.test(t)) return "In transit";
  return "Other";
}

export async function courierRows(): Promise<CourierRow[]> {
  const rows = await allRows<DbRow>("app_courier_rows", "select=cn,status,order_ref,kind&order=id.asc");
  return rows.map((r) => ({ cn: r.cn, status: r.status, order: r.order_ref, kind: r.kind }));
}

export async function saveCourierFile(csv: string) {
  const rows: CourierRow[] = [];
  for (const line of csv.split(/\r?\n/)) {
    const parts = line.split(",").map((p) => p.trim().replace(/^"|"$/g, ""));
    if (parts.length < 2 || /consignment|status/i.test(parts[0])) continue;
    const cn = parts[0].slice(0, 40);
    const status = parts[1].slice(0, 80);
    if (!cn || !status) continue;
    rows.push({ cn, status, order: (parts[2] || "").slice(0, 40), kind: statusKind(status) });
    if (rows.length >= 5000) break;
  }
  if (!rows.length) throw new Error("empty");
  // Replaces the whole table. Not transactional: if an insert fails after the delete, the table is left partial.
  await dbDelete("app_courier_rows", "id=not.is.null");
  const dbRows: DbRow[] = rows.map((r) => ({ cn: r.cn, status: r.status, order_ref: r.order, kind: r.kind }));
  for (let i = 0; i < dbRows.length; i += 500) await dbInsert("app_courier_rows", dbRows.slice(i, i + 500));
  return rows.length;
}
