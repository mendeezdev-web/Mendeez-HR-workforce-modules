import Link from "next/link";
import { Card, CardContent } from "@/components/ui/card";
import type { CashAlert } from "@/lib/types";

const money = (n: number) => "Rs " + new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 }).format(Math.round(n));
const dayLabel = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const TONE = { red: "text-red-700", amber: "text-amber-700", green: "text-emerald-700" } as const;
const days = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;

/**
 * "DSR not entered in GTech" and "Cash not deposited", side by side. They are two problems with two people to call: a
 * missing report says nothing about where the cash is. `alerts` null = the cash book could not be read.
 */
export function CashAlerts({ alerts, one = false }: { alerts: CashAlert[] | null; one?: boolean }) {
  if (!alerts) return <p className="mt-2 text-sm text-red-700">The shop cash book could not be read just now, so these alerts are not shown. Reload in a minute.</p>;
  const dsr = alerts.filter((a) => a.dsr.level !== "green").sort((a, b) => b.dsr.days - a.dsr.days);
  const cash = alerts.filter((a) => a.deposit && a.deposit.level !== "green").sort((a, b) => b.deposit!.amount - a.deposit!.amount);
  const uncounted = alerts.filter((a) => !a.deposit);
  const link = (a: CashAlert) => (one ? null : <Link href={`/outlets/cash?shop=${a.code}`} className="underline underline-offset-4">{a.name}</Link>);
  return (
    <div className="mt-2 grid gap-3 md:grid-cols-2">
      <Card>
        <CardContent>
          <h3 className="text-sm font-medium">DSR not entered in GTech</h3>
          {dsr.length ? (
            <ul className="mt-2 grid gap-1 text-sm">
              {dsr.map((a) => (
                <li key={a.code}>
                  {link(a)} <span className={`font-medium ${TONE[a.dsr.level]}`}>{days(a.dsr.days)}</span>
                  <span className="text-muted-foreground">{a.dsr.last ? `, last entered for ${dayLabel(a.dsr.last)}` : ", none entered in the last three months"}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-sm text-emerald-700">Entered up to the last full day.</p>
          )}
          <p className="mt-2 text-xs text-muted-foreground">Sales days with no Daily Sales Report. This does not mean the cash is missing.</p>
        </CardContent>
      </Card>
      <Card>
        <CardContent>
          <h3 className="text-sm font-medium">Cash not deposited</h3>
          {cash.length ? (
            <ul className="mt-2 grid gap-1 text-sm">
              {cash.map((a) => (
                <li key={a.code}>
                  {link(a)} <span className={`font-medium ${TONE[a.deposit!.level]}`}>{money(a.deposit!.amount)}</span>
                  <span className="text-muted-foreground"> from {days(a.deposit!.days)}, oldest {dayLabel(a.deposit!.oldest)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className={`mt-2 text-sm ${uncounted.length === alerts.length ? "text-muted-foreground" : "text-emerald-700"}`}>{uncounted.length === alerts.length ? "Not known until the first cash count is saved." : "Every earlier day has its deposit recorded."}</p>
          )}
          <p className="mt-2 text-xs text-muted-foreground">
            From the deposits recorded in this dashboard. The newest day is not counted yet.{!one && uncounted.length && uncounted.length < alerts.length ? ` No first cash count yet: ${uncounted.map((a) => a.name).join(", ")}.` : ""}
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
