import { requireModule } from "@/lib/access";
import { Shell } from "@/components/shell";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { supabaseConfigured } from "@/lib/api/supabase";
import { getIntake } from "@/lib/live/ecom-intake";

export const dynamic = "force-dynamic";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });

function money(n: number) {
  return "Rs " + pkr.format(Math.round(n));
}

function pct(n: number | null) {
  return n == null ? "—" : `${Math.round(n * 100)}%`;
}

function dayLabel(iso: string) {
  return new Date(iso + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
}

export default async function EcomIntakePage() {
  const email = await requireModule("ecom-ops");
  let error = "";
  let data: Awaited<ReturnType<typeof getIntake>> | null = null;
  if (!supabaseConfigured()) {
    error = "Add SUPABASE_URL and SUPABASE_SERVICE_KEY to mendeez-live/.env.local, then restart.";
  } else {
    try {
      data = await getIntake(14);
    } catch {
      error = "Supabase did not answer.";
    }
  }
  const days = data ? [...data.days].reverse() : [];

  return (
    <Shell title="Order intake" email={email} info={<>Orders as they arrive in Supabase, last 14 days, Pakistan time. Today is partial. Status changes (confirmed, dispatched, delivered) are not recorded there yet, so this shows intake only.</>}>
      
      {error ? (
        <Card className="mt-4">
          <CardContent>{error}</CardContent>
        </Card>
      ) : null}

      {data ? (
        <>
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <Card>
              <CardContent>
                <p className="text-xs uppercase tracking-wide text-muted-foreground">Orders</p>
                <p className="mt-1 text-2xl font-semibold tabular-nums">{data.orders.toLocaleString("en-US")}</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent>
                <p className="text-xs uppercase tracking-wide text-muted-foreground">Order value</p>
                <p className="mt-1 text-2xl font-semibold tabular-nums">{money(data.value)}</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent>
                <p className="text-xs uppercase tracking-wide text-muted-foreground">Cash on delivery</p>
                <p className="mt-1 text-2xl font-semibold tabular-nums">{pct(data.codShare)}</p>
              </CardContent>
            </Card>
          </div>

          <div className="mt-6 overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Day</TableHead>
                  <TableHead className="text-right">Orders</TableHead>
                  <TableHead className="text-right">Order value</TableHead>
                  <TableHead className="text-right">COD orders</TableHead>
                  <TableHead className="text-right">COD share</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {days.map((d) => (
                  <TableRow key={d.day}>
                    <TableCell>{dayLabel(d.day)}</TableCell>
                    <TableCell className="text-right tabular-nums">{d.orders}</TableCell>
                    <TableCell className="text-right tabular-nums">{money(d.value)}</TableCell>
                    <TableCell className="text-right tabular-nums">{d.cod}</TableCell>
                    <TableCell className="text-right tabular-nums">{pct(d.orders ? d.cod / d.orders : null)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <p className="mt-3 text-xs text-muted-foreground">Read from Supabase at {data.generated} (Pakistan time).</p>
        </>
      ) : null}
    </Shell>
  );
}
