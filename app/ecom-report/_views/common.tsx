import type { Col, Tone } from "@/lib/types";
import type { ReactNode } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "cn";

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
    <Card>
      <CardContent>
        <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
        <p className={`mt-1 text-2xl font-semibold tabular-nums ${toneText(tone)}`}>{value}</p>
        {sub ? <p className="mt-1 text-sm text-muted-foreground">{sub}</p> : null}
      </CardContent>
    </Card>
  );
}

export function Panel({ title, sub, children, className = "" }: { title: string; sub?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <Card className={cn("mt-4 text-base", className)}>
      <CardContent>
        <section>
          <h3 className="text-sm font-medium">{title}</h3>
          {sub ? <p className="mt-0.5 text-xs text-muted-foreground">{sub}</p> : null}
          <div className="mt-3">{children}</div>
        </section>
      </CardContent>
    </Card>
  );
}

export function Banner({ tone = "warn", children }: { tone?: "warn" | "info" | "bad" | "good"; children: ReactNode }) {
  const variant = tone === "bad" ? "error" : tone === "good" ? "success" : tone === "info" ? "info" : "warning";
  return (
    <Alert variant={variant} className="mt-4 rounded-xl px-4 py-3">
      <AlertDescription className="text-inherit">{children}</AlertDescription>
    </Alert>
  );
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

// One table style for the whole report. Each row is a list of cells, in the same order as the columns.
export function DataTable({ cols, rows, empty = "Nothing to show." }: { cols: Col[]; rows: ReactNode[][]; empty?: string }) {
  return (
    <Card className="mt-2 py-0">
      <CardContent className="px-0">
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
      </CardContent>
    </Card>
  );
}

// Plain note when a feed has no value for a window (e.g. Google has no last-14-days pull).
export function NoWindow() {
  return <span className="text-muted-foreground">not in this feed</span>;
}
