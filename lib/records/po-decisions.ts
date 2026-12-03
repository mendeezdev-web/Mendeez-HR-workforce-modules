import { dbSelect, dbUpsert, eq } from "@/lib/api/db";

export type PoDecision = { status: "approved" | "rejected" | "on_hold"; at: string; by: string; note: string };

type DecisionRow = {
  kind: "fabric" | "trims";
  po: string;
  status: PoDecision["status"];
  note: string;
  by: string;
  at: string;
};

function fromRow(r: DecisionRow): PoDecision {
  return { status: r.status, at: r.at, by: r.by, note: r.note };
}

export async function decisionFor(kind: "fabric" | "trims", po: string): Promise<PoDecision | null> {
  const rows = await dbSelect<DecisionRow>("app_po_decisions", `select=*&kind=${eq(kind)}&po=${eq(po)}`);
  return rows[0] ? fromRow(rows[0]) : null;
}

export async function allDecisions(): Promise<Record<string, PoDecision>> {
  const rows = await dbSelect<DecisionRow>("app_po_decisions");
  const out: Record<string, PoDecision> = {};
  for (const r of rows) out[`${r.kind}|${r.po}`] = fromRow(r);
  return out;
}

export async function saveDecision(kind: "fabric" | "trims", po: string, status: PoDecision["status"], note: string, email: string) {
  if (!/^[A-Z]{2,5}-\d{3,8}$/.test(po)) throw new Error("bad-po");
  await dbUpsert(
    "app_po_decisions",
    [
      {
        kind,
        po,
        status,
        note: note.trim().slice(0, 240),
        by: email,
        at: new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 16).replace("T", " "),
      },
    ],
    "kind,po",
  );
}
