import { ReadMore } from "@/components/read-more";
import { Shell } from "@/components/shell";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireModule, shopLock } from "@/lib/access";
import { scopeFor } from "@/lib/access-shops";
import { inScope } from "@/lib/access-scope";
import { getLeaderboard, type LeaderRow } from "@/lib/live/outlet-leaderboard";

export const dynamic = "force-dynamic";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });

function money(value: number) {
  return "PKR " + pkr.format(Math.round(value));
}

function when(day: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return day;
  return new Date(day + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}

function medal(rank: number) {
  return rank === 1 ? "🥇" : rank === 2 ? "🥈" : rank === 3 ? "🥉" : String(rank);
}

function DsrCell({ row }: { row: LeaderRow }) {
  const dsr = row.dsr;
  if (!dsr) return <span className="text-muted-foreground">—</span>;
  if (dsr.neverFiled) return <Badge className="bg-red-100 text-red-800" title="This shop has never filed a Daily Sales Report in GTech">never filed</Badge>;
  if (dsr.missing.length) {
    return (
      <Badge className="bg-red-100 text-red-800" title={`Sales days without a Daily Sales Report this month: ${dsr.missing.map(when).join(", ")}`}>
        not filed {dsr.missing.length} {dsr.missing.length === 1 ? "day" : "days"}
      </Badge>
    );
  }
  return <Badge className="bg-emerald-100 text-emerald-800">filed daily</Badge>;
}

export default async function OutletLeaderboardPage() {
  const email = await requireModule("outlets");
  const locked = shopLock(email);
  // Shop managers see every shop's percentage and their own shop highlighted, but no rupees (as in the old app). Head
  // office sees sold and target for every shop; a regional manager for the shops of both territories.
  const scope = locked ? null : await scopeFor(email, true);
  const showsMoney = (code: string) => scope != null && inScope(scope, code);
  const anyMoney = scope != null && (scope.all || scope.shops.length > 0);
  const data = await getLeaderboard();
  const mine = locked ? data.rows.find((row) => row.code === locked) : undefined;

  return (
    <Shell title="Leaderboard" email={email}>
      <h2 className="mt-2 text-lg font-semibold">🏆 Outlet Leaderboard</h2>
      <ReadMore
        text={`All outlets ranked by how much of this month's target they have reached${locked ? " - your shop is highlighted" : ""}. That is what pays the commission.${data.through ? ` Full days through ${when(data.through)}; today is not included.` : ""} Red mark = GTech's Daily Sales Report was skipped on a sales day this month; every shop files it every day.`}
        lines={3}
        className="mt-2 text-sm text-muted-foreground"
      />
      {data.error ? <Card className="mt-4"><CardContent>{data.error}</CardContent></Card> : null}
      {data.dsrError ? <p className="mt-2 text-sm text-amber-700">{data.dsrError}</p> : null}

      {mine ? (
        <Card className="mt-4 py-0">
          <CardContent className="p-6 text-center">
            <p className="text-sm text-muted-foreground">Your shop this month — on target achievement</p>
            <p className="my-1 text-4xl font-extrabold">
              {mine.rank <= 3 ? medal(mine.rank) : "🏆"} #{mine.rank} <span className="text-xl font-semibold text-muted-foreground">of {data.rows.length}</span>
            </p>
            <p className="text-sm">{mine.pct == null ? "No target set" : `${mine.pct}% of your monthly target reached`}</p>
          </CardContent>
        </Card>
      ) : null}

      {data.rows.length ? (
        <Card className="mt-4 py-0">
          <CardContent className="px-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>#</TableHead>
                  <TableHead>Outlet</TableHead>
                  <TableHead className="text-right">Achieved</TableHead>
                  <TableHead>Daily Sales Report</TableHead>
                  {anyMoney ? <TableHead className="text-right">Sold</TableHead> : null}
                  {anyMoney ? <TableHead className="text-right">Target</TableHead> : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.rows.map((row) => {
                  const me = row.code === locked;
                  return (
                    <TableRow key={row.code} className={me ? "bg-amber-50 dark:bg-amber-950/30" : undefined}>
                      <TableCell>{medal(row.rank)}</TableCell>
                      <TableCell className={me ? "font-semibold" : undefined}>
                        {row.name}
                        {me ? " (you)" : ""}
                      </TableCell>
                      <TableCell className="text-right font-semibold tabular-nums">{row.pct == null ? "—" : `${row.pct}%`}</TableCell>
                      <TableCell>
                        <DsrCell row={row} />
                      </TableCell>
                      {anyMoney ? <TableCell className="text-right tabular-nums">{showsMoney(row.code) ? money(row.sold) : "—"}</TableCell> : null}
                      {anyMoney ? <TableCell className="text-right tabular-nums">{showsMoney(row.code) ? money(row.target) : "—"}</TableCell> : null}
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      ) : !data.error ? (
        <p className="mt-4 text-sm text-muted-foreground">Standings aren’t available yet — check back after the next sales sync.</p>
      ) : null}
    </Shell>
  );
}
