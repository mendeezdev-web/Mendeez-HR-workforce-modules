import { SHOPS } from "@/lib/shops";
import { dbInsert, dbSelect, dbUpdate, eq } from "@/lib/api/db";

export const PLACES = [...SHOPS.map((s) => s.name), "Head office", "Warehouse", "E-commerce"];
export const KINDS = ["Repair", "IT fault", "Admin"] as const;

export type DeskItem = {
  id: string;
  place: string;
  kind: (typeof KINDS)[number];
  what: string;
  owner: string;
  due: string;
  cost: number | null;
  status: "open" | "done" | "declined";
  at: string;
};

type DeskRow = {
  id: string;
  place: string;
  kind: DeskItem["kind"];
  what: string;
  owner: string;
  due: string;
  cost: number | null;
  status: DeskItem["status"];
  at: string;
};

function fromRow(r: DeskRow): DeskItem {
  return {
    id: r.id,
    place: r.place,
    kind: r.kind,
    what: r.what,
    owner: r.owner,
    due: r.due,
    cost: r.cost,
    status: r.status,
    at: new Date(r.at).toISOString(),
  };
}

export async function listDesk(): Promise<DeskItem[]> {
  const rows = await dbSelect<DeskRow>("app_desk_items");
  return rows.map(fromRow).sort((a, b) => (a.due || "9999").localeCompare(b.due || "9999"));
}

export async function addDesk(input: { place: string; kind: string; what: string; owner: string; due: string; cost: string }) {
  if (!PLACES.includes(input.place)) throw new Error("bad-place");
  const kind = KINDS.find((k) => k === input.kind);
  const what = input.what.trim().slice(0, 240);
  if (!kind || !what) throw new Error("bad-item");
  const due = /^\d{4}-\d{2}-\d{2}$/.test(input.due) ? input.due : "";
  const cost = input.cost.trim() === "" ? null : Math.round(Number(input.cost));
  if (cost != null && !Number.isFinite(cost)) throw new Error("bad-cost");
  await dbInsert("app_desk_items", [
    {
      id: Date.now().toString(36),
      place: input.place,
      kind,
      what,
      owner: input.owner.trim().slice(0, 80),
      due,
      cost,
      status: "open",
      at: new Date().toISOString(),
    },
  ]);
}

export async function closeDesk(id: string, status: "done" | "declined", cost: string) {
  const [row] = await dbSelect<DeskRow>("app_desk_items", `select=*&id=${eq(id)}`);
  if (!row || row.status !== "open") throw new Error("closed");
  const values: { status: string; cost?: number } = { status };
  if (cost.trim()) {
    const n = Math.round(Number(cost));
    if (!Number.isFinite(n)) throw new Error("bad-cost");
    values.cost = n;
  }
  const rows = await dbUpdate<DeskRow>("app_desk_items", `id=${eq(id)}&status=${eq("open")}`, values);
  if (rows.length === 0) throw new Error("closed");
}
