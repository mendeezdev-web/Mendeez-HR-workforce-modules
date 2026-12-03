import { dbInsert, dbSelect, dbUpdate, eq } from "@/lib/api/db";

export type Look = { id: string; title: string; pieces: string; note: string; status: "planned" | "shot" | "posted"; at: string };

type LookRow = {
  id: string;
  title: string;
  pieces: string;
  note: string;
  status: Look["status"];
  at: string;
};

function fromRow(r: LookRow): Look {
  return {
    id: r.id,
    title: r.title,
    pieces: r.pieces,
    note: r.note,
    status: r.status,
    at: new Date(r.at).toISOString(),
  };
}

export async function listLooks(): Promise<Look[]> {
  const rows = await dbSelect<LookRow>("app_looks");
  return rows.map(fromRow).sort((a, b) => (a.at < b.at ? 1 : -1));
}

export async function addLook(title: string, pieces: string, note: string) {
  const name = title.trim().slice(0, 120);
  if (!name) throw new Error("need-title");
  await dbInsert("app_looks", [
    {
      id: Date.now().toString(36),
      title: name,
      pieces: pieces.trim().slice(0, 240),
      note: note.trim().slice(0, 500),
      status: "planned",
      at: new Date().toISOString(),
    },
  ]);
}

export async function setLook(id: string, status: Look["status"], note: string) {
  const values: { status: string; note?: string } = { status };
  if (note.trim()) values.note = note.trim().slice(0, 500);
  const rows = await dbUpdate<LookRow>("app_looks", `id=${eq(id)}`, values);
  if (rows.length === 0) throw new Error("missing");
}
