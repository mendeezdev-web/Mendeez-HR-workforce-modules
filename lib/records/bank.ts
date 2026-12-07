import { createHash } from "node:crypto";
import { dbInsert, dbSelect, eq } from "@/lib/api/db";

export type BankLine = {
  id: string;
  date: string;
  description: string;
  debit: number;
  credit: number;
  category: string;
};

type AccountRow = { id: string; bank: string; last4: string };
type LineRow = { account_id: string; id: string; date: string; description: string; debit: number; credit: number; category: string };

const PAGE = 1000;
// PostgREST caps each response, so keep asking for the next page until one comes back empty.
// The query must carry an order so the pages line up.
async function allRows<T>(table: string, query: string): Promise<T[]> {
  const out: T[] = [];
  for (;;) {
    const rows = await dbSelect<T>(table, `${query}&limit=${PAGE}&offset=${out.length}`);
    if (!rows.length) return out;
    out.push(...rows);
  }
}

function lineOf(r: LineRow): BankLine {
  return { id: r.id, date: r.date, description: r.description, debit: Number(r.debit), credit: Number(r.credit), category: r.category };
}

const RULES: [RegExp, string][] = [
  [/keenu|hbl ?pos|merchant|visa|master ?card/i, "Card settlement"],
  [/giftkarte|gift ?karte/i, "GiftKarte"],
  [/postex|post ex|mnp|blueex|cod|courier/i, "COD remittance"],
  [/cash ?dep|cdm|cash deposit/i, "Shop deposit"],
  [/salar|payroll|wages/i, "Salaries"],
  [/\brent\b|lease/i, "Rent"],
  [/k-?electric|ssgc|ptcl|utility/i, "Utilities"],
  [/fbr|withholding|sales tax|income tax/i, "Tax"],
  [/charges|fee|commission|markup/i, "Bank charges"],
];

function money(v: string) {
  const s = v.replace(/,/g, "").trim();
  if (!s) return 0;
  const neg = /^\(.*\)$/.test(s) || s.startsWith("-");
  const x = Number(s.replace(/[()]/g, "").replace(/^-/, ""));
  return Number.isFinite(x) ? (neg ? -Math.abs(x) : x) : 0;
}

function dateOf(v: string) {
  const s = v.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const m = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (!m) return "";
  return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
}

function category(description: string) {
  for (const [re, name] of RULES) if (re.test(description)) return name;
  return "Unclassified";
}

export async function listAccounts() {
  const accounts = await dbSelect<AccountRow>("app_bank_accounts", "select=id,bank,last4&order=created_at.asc,id.asc");
  const lines = await allRows<Pick<LineRow, "account_id" | "category" | "debit" | "credit">>(
    "app_bank_lines",
    "select=account_id,category,debit,credit&order=account_id.asc,id.asc",
  );
  return accounts.map((a) => {
    const mine = lines.filter((l) => l.account_id === a.id);
    return {
      id: a.id,
      bank: a.bank,
      last4: a.last4,
      lines: mine.length,
      unclassified: mine.filter((l) => l.category === "Unclassified").length,
      credit: mine.reduce((s, l) => s + Number(l.credit), 0),
      debit: mine.reduce((s, l) => s + Number(l.debit), 0),
    };
  });
}

/** Newest 200 lines by statement date, newest first. */
export async function accountLines(id: string): Promise<BankLine[]> {
  const rows = await dbSelect<LineRow>(
    "app_bank_lines",
    `select=id,date,description,debit,credit,category&account_id=${eq(id)}&order=date.desc,id.desc&limit=200`,
  );
  return rows.map(lineOf);
}

export async function addAccount(bank: string, last4: string) {
  const name = bank.trim().slice(0, 40);
  const tail = last4.replace(/\D/g, "").slice(-4);
  if (!name || tail.length !== 4) throw new Error("bad-account");
  const id = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 24) + "-" + tail;
  // An existing id is left as it is and returned. Not an upsert, so the bank label is not overwritten.
  const existing = await dbSelect<{ id: string }>("app_bank_accounts", `select=id&id=${eq(id)}`);
  if (!existing.length) await dbInsert("app_bank_accounts", [{ id, bank: name, last4: tail }]);
  return id;
}

export async function importStatement(id: string, csv: string) {
  const found = await dbSelect<{ id: string }>("app_bank_accounts", `select=id&id=${eq(id)}`);
  if (!found.length) throw new Error("missing");
  const existing = await allRows<{ id: string }>("app_bank_lines", `select=id&account_id=${eq(id)}&order=id.asc`);
  const seen = new Set(existing.map((l) => l.id));
  const fresh: { account_id: string; id: string; date: string; description: string; debit: number; credit: number; category: string }[] = [];
  for (const line of csv.split(/\r?\n/)) {
    const parts = line.split(",").map((p) => p.trim().replace(/^"|"$/g, ""));
    if (parts.length < 3) continue;
    const date = dateOf(parts[0]);
    if (!date) continue;
    const description = parts[1].slice(0, 180);
    const debit = Math.abs(money(parts[2] || "0"));
    const credit = Math.abs(money(parts[3] || "0"));
    if (!debit && !credit) continue;
    const idHash = createHash("sha1").update([date, credit, debit, description.toLowerCase()].join("|")).digest("hex").slice(0, 16);
    if (seen.has(idHash)) continue;
    seen.add(idHash);
    fresh.push({ account_id: id, id: idHash, date, description, debit, credit, category: category(description) });
    if (fresh.length >= 2000) break;
  }
  // Not transactional: a failed chunk leaves the earlier chunks saved. Re-importing the same statement dedupes them.
  for (let i = 0; i < fresh.length; i += 500) await dbInsert("app_bank_lines", fresh.slice(i, i + 500));
  return fresh.length;
}

/** Every debit line on or after `since` (YYYY-MM-DD), across all accounts, with the account named as "Bank 1234". */
export async function bankDebitsSince(since: string): Promise<{ id: string; date: string; description: string; debit: number; account: string }[]> {
  const accounts = await dbSelect<AccountRow>("app_bank_accounts", "select=id,bank,last4");
  const name = new Map(accounts.map((a) => [a.id, `${a.bank} ${a.last4}`]));
  const rows = await allRows<LineRow>(
    "app_bank_lines",
    `select=account_id,id,date,description,debit,credit,category&debit=gt.0&date=gte.${encodeURIComponent(since)}&order=date.asc,id.asc`,
  );
  return rows.map((r) => ({ id: `${r.account_id}:${r.id}`, date: String(r.date).slice(0, 10), description: r.description, debit: Number(r.debit), account: name.get(r.account_id) ?? "" }));
}
