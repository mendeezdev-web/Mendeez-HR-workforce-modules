import { supabaseSelectAll } from "@/lib/api/supabase";

// Order intake from Supabase (oms_orders). That table records orders as they arrive; status
// changes are not written there yet, so this is intake only. Days are Pakistan time (UTC+5).

const FRESH_MS = 60_000;

type Row = { created_at: string; total: number | string | null; payment_method: string | null };

export type IntakeDay = { day: string; orders: number; value: number; cod: number };

export type Intake = {
  from: string;
  to: string;
  days: IntakeDay[];
  orders: number;
  value: number;
  codShare: number | null;
  generated: string;
};

let cache: { at: number; days: number; data: Intake } | null = null;

function shiftDay(day: string, n: number) {
  return new Date(Date.parse(day + "T00:00:00Z") + n * 86400000).toISOString().slice(0, 10);
}

function pktDay(iso: string) {
  return new Date(Date.parse(iso) + 5 * 3600 * 1000).toISOString().slice(0, 10);
}

export async function getIntake(days = 14): Promise<Intake> {
  if (cache && cache.days === days && Date.now() - cache.at < FRESH_MS) return cache.data;

  const generatedAt = new Date(Date.now() + 5 * 3600 * 1000);
  const to = generatedAt.toISOString().slice(0, 10);
  const from = shiftDay(to, -(days - 1));
  const start = encodeURIComponent(`${from}T00:00:00+05:00`);

  const rows = await supabaseSelectAll<Row>(
    "oms_orders",
    `select=created_at,total,payment_method&created_at=gte.${start}`,
  );

  const byDay = new Map<string, IntakeDay>();
  for (let i = 0; i < days; i++) {
    const day = shiftDay(from, i);
    byDay.set(day, { day, orders: 0, value: 0, cod: 0 });
  }
  for (const r of rows) {
    const row = byDay.get(pktDay(r.created_at));
    if (!row) continue;
    row.orders += 1;
    row.value += Number(r.total) || 0;
    if ((r.payment_method || "").toUpperCase() === "COD") row.cod += 1;
  }

  const list = [...byDay.values()];
  const orders = list.reduce((s, d) => s + d.orders, 0);
  const value = list.reduce((s, d) => s + d.value, 0);
  const cod = list.reduce((s, d) => s + d.cod, 0);

  const data: Intake = {
    from,
    to,
    days: list,
    orders,
    value,
    codShare: orders ? cod / orders : null,
    generated: generatedAt.toISOString().slice(0, 16).replace("T", " "),
  };
  cache = { at: Date.now(), days, data };
  return data;
}
