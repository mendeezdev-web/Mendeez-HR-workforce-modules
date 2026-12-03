import { DbError, dbInsert, dbSelect, dbUpdate, eq } from "@/lib/api/db";
import { shopByCode } from "@/lib/shops";

export type DemandStatus = "requested" | "approved" | "declined" | "on_way" | "received";

export type Demand = {
  id: number;
  shop: string;
  shopName: string;
  what: string;
  qty: number;
  status: DemandStatus;
  reason: string;
  created_at: string;
  updated_at: string;
  updated_by: string;
};

type DemandRow = {
  id: number;
  shop: string;
  shop_name: string;
  what: string;
  qty: number;
  status: DemandStatus;
  reason: string;
  created_at: string;
  updated_at: string;
  updated_by: string;
};

function fromRow(r: DemandRow): Demand {
  return {
    id: r.id,
    shop: r.shop,
    shopName: r.shop_name,
    what: r.what,
    qty: r.qty,
    status: r.status,
    reason: r.reason,
    created_at: r.created_at,
    updated_at: r.updated_at,
    updated_by: r.updated_by,
  };
}

async function findDemand(id: number): Promise<Demand | null> {
  const rows = await dbSelect<DemandRow>("app_demands", `select=*&id=${eq(id)}`);
  return rows[0] ? fromRow(rows[0]) : null;
}

function pkt() {
  return new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 16).replace("T", " ");
}

export async function listDemands(): Promise<Demand[]> {
  const rows = await dbSelect<DemandRow>("app_demands");
  return rows.map(fromRow).sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
}

export async function addDemand(shop: string, what: string, qty: number, email: string): Promise<number> {
  const known = shopByCode(shop);
  if (!known) throw new Error("unknown-shop");
  const text = what.trim().slice(0, 180);
  if (!text || !Number.isFinite(qty) || qty <= 0) throw new Error("bad-demand");
  const now = pkt();
  const [row] = await dbInsert<DemandRow>("app_demands", [
    {
      shop,
      shop_name: known.name,
      what: text,
      qty: Math.round(qty),
      status: "requested",
      reason: "",
      created_at: now,
      updated_at: now,
      updated_by: email,
    },
  ]);
  if (!row) throw new DbError("app_demands insert returned no row");
  return row.id;
}

export async function moveDemand(id: number, status: DemandStatus, email: string, reason = "") {
  const row = await findDemand(id);
  if (!row) throw new Error("missing-demand");
  const allowed: Record<DemandStatus, DemandStatus[]> = {
    requested: ["approved", "declined"],
    approved: ["on_way", "declined"],
    declined: [],
    on_way: ["received"],
    received: [],
  };
  if (!allowed[row.status].includes(status)) throw new Error("bad-status");
  if (status === "declined" && !reason.trim()) throw new Error("need-reason");
  await dbUpdate<DemandRow>("app_demands", `id=${eq(id)}`, {
    status,
    reason: status === "declined" ? reason.trim().slice(0, 240) : row.reason,
    updated_at: pkt(),
    updated_by: email,
  });
}
