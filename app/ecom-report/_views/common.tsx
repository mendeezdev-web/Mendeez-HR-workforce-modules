import type { ReactNode } from "react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const CARD = "rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 p-4";
export const TABLE_WRAP = "mt-2 overflow-x-auto rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10";
export const SECTION_TITLE = "mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground";

export const pkrFmt = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });
export const num = new Intl.NumberFormat("en-PK");

export function money(n: number | null | undefined) {
  return n == null || !Number.isFinite(n) ? "—" : "Rs " + pkrFmt.format(Math.round(n));
}

// Rupees with Cr / M / k abbreviation for large totals (same idea as the legacy rsC helper).
export function rsC(n: number | null | undefined) {
  if (n == null || !Number.isFinite(n)) return "—";
  const a = Math.abs(n);
  if (a >= 1e7) return "Rs " + (n / 1e7).toFixed(2) + " Cr";
  if (a >= 1e6) return "Rs " + (n / 1e6).toFixed(2) + " M";
  if (a >= 1e4) return "Rs " + (n / 1e3).toFixed(1) + "k";
  return money(n);
}

export function pct(n: number | null | undefined, digits = 1) {
  return n == null || !Number.isFinite(n) ? "—" : `${n.toFixed(digits)}%`;
}

export function x(n: number | null | undefined, digits = 2) {
  return n == null || !Number.isFinite(n) ? "—" : `${n.toFixed(digits)}×`;
}

export function int(n: number | null | undefined) {
  return n == null || !Number.isFinite(n) ? "—" : num.format(Math.round(n));
}

export type Tone = "good" | "warn" | "bad" | "info" | "dim" | "";

export function toneText(t: Tone) {
  switch (t) {
    case "good":
      return "text-emerald-700";
    case "warn":
      return "text-amber-700";
    case "bad":
      return "text-red-700";
    case "info":
      return "text-sky-700";
    case "dim":
      return "text-muted-foreground";
    default:
      return "";
  }
}

export function Kpi({ label, value, sub, tone = "" }: { label: string; value: ReactNode; sub?: ReactNode; tone?: Tone }) {
  return (
    <div className={CARD}>
      <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className={`mt-1 text-2xl font-semibold tabular-nums ${toneText(tone)}`}>{value}</p>
      {sub ? <p className="mt-1 text-sm text-muted-foreground">{sub}</p> : null}
    </div>
  );
}

export function Panel({ title, sub, children, className = "" }: { title: string; sub?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`${CARD} mt-4 ${className}`}>
      <h3 className="text-sm font-medium">{title}</h3>
      {sub ? <p className="mt-0.5 text-xs text-muted-foreground">{sub}</p> : null}
      <div className="mt-3">{children}</div>
    </section>
  );
}

export function Banner({ tone = "warn", children }: { tone?: "warn" | "info" | "bad" | "good"; children: ReactNode }) {
  const cls =
    tone === "bad"
      ? "border-red-300 bg-red-50 text-red-800"
      : tone === "good"
        ? "border-emerald-300 bg-emerald-50 text-emerald-800"
        : tone === "info"
          ? "border-sky-300 bg-sky-50 text-sky-800"
          : "border-amber-300 bg-amber-50 text-amber-800";
  return <div className={`mt-4 rounded-xl border px-4 py-3 text-sm ${cls}`}>{children}</div>;
}

export function Missing({ name, file }: { name: string; file: string }) {
  return <p className="text-sm text-muted-foreground">{name} is not connected yet. Source: {file}.</p>;
}

export function KvTable({ rows }: { rows: [string, string][] }) {
  return (
    <Table>
      <TableBody>
        {rows.map(([k, v]) => (
          <TableRow key={k}>
            <TableCell className="text-muted-foreground">{k}</TableCell>
            <TableCell className="text-right tabular-nums">{v}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

export type Col = { label: string; right?: boolean };

// One table style for the whole report. Each row is a list of cells, in the same order as the columns.
export function DataTable({ cols, rows, empty = "Nothing to show." }: { cols: Col[]; rows: ReactNode[][]; empty?: string }) {
  return (
    <div className={TABLE_WRAP}>
      <Table>
        <TableHeader>
          <TableRow>
            {cols.map((c) => (
              <TableHead key={c.label} className={c.right ? "text-right" : undefined}>
                {c.label}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.length ? (
            rows.map((r, i) => (
              <TableRow key={i}>
                {r.map((cell, j) => (
                  <TableCell key={j} className={cols[j]?.right ? "text-right tabular-nums" : undefined}>
                    {cell}
                  </TableCell>
                ))}
              </TableRow>
            ))
          ) : (
            <TableRow>
              <TableCell colSpan={cols.length} className="text-muted-foreground">
                {empty}
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
    </div>
  );
}

// Plain note when a feed has no value for a window (e.g. Google has no last-14-days pull).
export function NoWindow() {
  return <span className="text-muted-foreground">not in this feed</span>;
}
