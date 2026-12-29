// Reads both cash books for reconcile.mjs and import.mjs. The old app's comes from its repo next to this one, the new
// app's from Supabase. Nothing here writes.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

export const SHOP_NAMES = { "00100010001": "DHA", "00100010002": "Badar", "00100010003": "Ocean", "00100010004": "Atrium", "00100010008": "Tariq Road", "00100010009": "Lucky One", "00100010017": "Square One", "00100010018": "Malir", "00100010023": "Dolmen" };

export function flag(name, fallback = "") {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? fallback : process.argv[i + 1] || fallback;
}

export function readOldBook(file) {
  const text = file ? readFileSync(file, "utf8") : execFileSync("git", ["-C", "../finance-dashboard", "show", "origin/main:data/app/shop_cash_records.json"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const book = JSON.parse(text.replace(/^﻿/, ""));
  return { updated: book.updated || "", entries: Object.entries(book.stores).flatMap(([store, s]) => s.entries.map((e) => ({ ...e, store: e.store || store }))) };
}

export function settings() {
  const env = Object.fromEntries(readFileSync(".env.local", "utf8").split(/\r?\n/).map((l) => l.match(/^([A-Z0-9_]+)=(.*)$/)).filter(Boolean).map((m) => [m[1], m[2].trim().replace(/^(["'])(.*)\1$/, "$2")]));
  const base = (env.SUPABASE_URL || "").replace(/\/+$/, "").replace(/\/rest\/v1$/, "");
  const key = env.SUPABASE_SERVICE_KEY || "";
  if (!base || !key) throw new Error("SUPABASE_URL and SUPABASE_SERVICE_KEY are needed in .env.local. Run this from the mendeez-live folder.");
  return { base, headers: { apikey: key, ...(key.startsWith("sb_") ? {} : { Authorization: `Bearer ${key}` }) } };
}

export async function readNewBook({ base, headers }) {
  const out = [];
  for (;;) {
    const res = await fetch(`${base}/rest/v1/app_shop_cash_entries?select=id,store,doc&order=id.asc&limit=1000&offset=${out.length}`, { headers });
    if (!res.ok) throw new Error(`The new cash book could not be read (${res.status}).`);
    const page = await res.json();
    out.push(...page);
    if (!page.length) break;
  }
  return out.map((r) => ({ ...r.doc, id: r.id, store: r.store }));
}
