import { DbError, dbInsert, dbSelect, dbUpdate, eq } from "@/lib/api/db";
import { shopByCode } from "@/lib/shops";

export type Complaint = {
  id: number;
  shop: string;
  shopName: string;
  item: string;
  note: string;
  verdict: "" | "justified" | "not_justified";
  status: "open" | "closed";
  created_at: string;
  updated_at: string;
  updated_by: string;
};

type ComplaintRow = {
  id: number;
  shop: string;
  shop_name: string;
  item: string;
  note: string;
  verdict: Complaint["verdict"];
  status: Complaint["status"];
  created_at: string;
  updated_at: string;
  updated_by: string;
};

function fromRow(r: ComplaintRow): Complaint {
  return {
    id: r.id,
    shop: r.shop,
    shopName: r.shop_name,
    item: r.item,
    note: r.note,
    verdict: r.verdict,
    status: r.status,
    created_at: r.created_at,
    updated_at: r.updated_at,
    updated_by: r.updated_by,
  };
}

async function findComplaint(id: number): Promise<Complaint | null> {
  const rows = await dbSelect<ComplaintRow>("app_complaints", `select=*&id=${eq(id)}`);
  return rows[0] ? fromRow(rows[0]) : null;
}

function pkt() {
  return new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 16).replace("T", " ");
}

export async function listComplaints(): Promise<Complaint[]> {
  const rows = await dbSelect<ComplaintRow>("app_complaints");
  return rows.map(fromRow).sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
}

export async function addComplaint(shop: string, item: string, note: string, email: string): Promise<number> {
  const known = shopByCode(shop);
  if (!known) throw new Error("unknown-shop");
  const text = item.trim().slice(0, 180);
  if (!text) throw new Error("bad-complaint");
  const now = pkt();
  const [row] = await dbInsert<ComplaintRow>("app_complaints", [
    {
      shop,
      shop_name: known.name,
      item: text,
      note: note.trim().slice(0, 240),
      verdict: "",
      status: "open",
      created_at: now,
      updated_at: now,
      updated_by: email,
    },
  ]);
  if (!row) throw new DbError("app_complaints insert returned no row");
  return row.id;
}

export async function judgeComplaint(id: number, verdict: "justified" | "not_justified", email: string) {
  const row = await findComplaint(id);
  if (!row || row.status !== "open") throw new Error("missing");
  await dbUpdate<ComplaintRow>("app_complaints", `id=${eq(id)}`, {
    verdict,
    status: "closed",
    updated_at: pkt(),
    updated_by: email,
  });
}
