import { randomBytes } from "node:crypto";
import { dbDelete, dbInsert, dbSelect, dbUpdate, eq } from "@/lib/api/db";
import { sendWhatsApp } from "@/lib/api/whatsapp";

const FLAGS = ["", "follow", "done"] as const;
const CAP = 200;

type Stored = {
  id: string;
  to: string;
  name: string;
  last4: string;
  text: string;
  at: string;
  direction: "in" | "out";
  flag: (typeof FLAGS)[number];
};

type MessageRow = {
  id: string;
  to_number: string;
  name: string;
  last4: string;
  text: string;
  at: string;
  direction: Stored["direction"];
  flag: Stored["flag"];
};

export type AishaCard = Omit<Stored, "to">;

function fromRow(r: MessageRow): Stored {
  return {
    id: r.id,
    to: r.to_number,
    name: r.name,
    last4: r.last4,
    text: r.text,
    at: r.at,
    direction: r.direction,
    flag: r.flag,
  };
}

async function findMessage(id: string): Promise<Stored | null> {
  const rows = await dbSelect<MessageRow>("app_messages", `select=*&id=${eq(id)}`);
  return rows[0] ? fromRow(rows[0]) : null;
}

// Keeps the newest CAP messages. `at` is "YYYY-MM-DD HH:MM" PKT text, which sorts correctly as text.
async function trimToCap() {
  const overflow = await dbSelect<{ id: string }>("app_messages", `select=id&order=at.desc&offset=${CAP}`);
  for (const row of overflow) await dbDelete("app_messages", `id=${eq(row.id)}`);
}

function last4(phone: string) {
  const digits = phone.replace(/\D/g, "");
  return digits.length >= 4 ? digits.slice(-4) : "";
}

function nowPkt() {
  return new Date(Date.now() + 5 * 3600e3).toISOString().replace("T", " ").slice(0, 16);
}

export async function listMessages(): Promise<AishaCard[]> {
  const rows = await dbSelect<MessageRow>("app_messages", "select=*&order=at.desc");
  return rows.map(fromRow).map(({ to: _to, ...card }) => card);
}

export async function saveInbound(input: { from: string; name: string; text: string; id?: string }) {
  const from = input.from.replace(/\D/g, "").slice(0, 20);
  if (!from) return;
  if (input.id && (await findMessage(input.id))) return;
  await dbInsert("app_messages", [
    {
      id: input.id || "in_" + randomBytes(6).toString("hex"),
      to_number: from,
      name: input.name.replace(/\s+/g, " ").trim().slice(0, 40) || "WhatsApp",
      last4: last4(from),
      text: input.text.replace(/\s+/g, " ").trim().slice(0, 500) || "A message that is not text.",
      at: nowPkt(),
      direction: "in",
      flag: "",
    },
  ]);
  await trimToCap();
}

export async function setFlag(id: string, flag: string) {
  if (!FLAGS.includes(flag as (typeof FLAGS)[number])) throw new Error("bad-flag");
  const row = await findMessage(id);
  if (!row) throw new Error("missing");
  await dbUpdate<MessageRow>("app_messages", `id=${eq(id)}`, { flag });
}

export async function sendReply(id: string, text: string) {
  const body = text.replace(/\s+/g, " ").trim().slice(0, 1000);
  if (!body) throw new Error("empty");
  const row = await findMessage(id);
  if (!row?.to) throw new Error("missing");
  await sendWhatsApp(row.to, body);
  await dbInsert("app_messages", [
    {
      id: "out_" + randomBytes(6).toString("hex"),
      to_number: row.to,
      name: row.name,
      last4: row.last4,
      text: body,
      at: nowPkt(),
      direction: "out",
      flag: "",
    },
  ]);
  await trimToCap();
}
