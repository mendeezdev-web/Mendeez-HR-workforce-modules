import { Info } from "@/components/info";
import { DESK } from "@/lib/constants";
import type { Tile } from "@/lib/types";
import Link from "next/link";
import { Suspense } from "react";
import { BlockLoading } from "@/components/block-loading";
import { Shell } from "@/components/shell";
import { ReadMore } from "@/components/read-more";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { getPlanningExtra } from "@/lib/live/planning-extra";
import { getPlanningReports } from "@/lib/live/planning-reports";
import { canOpen, requireModule } from "@/lib/access";

export const dynamic = "force-dynamic";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });

function money(n: number) {
  return "Rs " + pkr.format(Math.round(n));
}

function value(tile: Tile) {
  if (tile.kind === "rs") return money(tile.value);
  if (tile.kind === "pct") return `${tile.value}%`;
  return pkr.format(tile.value);
}

export default async function PlanningReportsPage() {
  const email = await requireModule("planning");
  const data = await getPlanningReports(canOpen(email, "finance") || canOpen(email, "ceo"));
  const pack = "tiles" in data && !data.error ? data : null;

  return (
    <Shell title="Planning reports" email={email}>
      <ReadMore
        className="text-sm text-muted-foreground"
        lines={2}
        text={`The money side of the planning desk, saved ${pack?.refreshed || "earlier"}. Every other planning page counts pieces; this one puts rupees on the same picture for head office: what is dead, and what the transfers are worth. The figures come from the planning snapshot, not from the ledger, and nothing here writes to GTech.`}
      />
      {data.error ? (
        <Card className="mt-4"><CardContent>{data.error}</CardContent></Card>
      ) : null}
      {pack ? (
        <>
          <section className="grid grid-cols-2 md:grid-cols-4 gap-3 mt-4">
            {pack.tiles.map((tile) => (
              <Card key={tile.label}>
                <CardContent>
                  <p className="text-xs uppercase tracking-wide text-muted-foreground">{tile.label}</p>
                  <p className="text-xl font-semibold mt-1 tabular-nums">{value(tile)}</p>
                  <ReadMore className="text-xs text-muted-foreground mt-1" lines={2} text={tile.note} />
                </CardContent>
              </Card>
            ))}
          </section>

          <h2 className="text-base font-semibold mt-8">Every shop against its ceiling</h2>
          <ReadMore
            className="mt-1 text-sm text-muted-foreground"
            lines={2}
            text="The ceiling is the pieces a shop should carry. Over is what sits above it, and the pull is held to whole colour sets so a shop does not end up with odd sizes. Room is what the shop can still take before its ceiling, and send is what the last restock pass would give it."
          />
          <Card className="mt-3 py-0"><CardContent className="px-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Shop</TableHead>
                  <TableHead className="text-right">On hand</TableHead>
                  <TableHead className="text-right">Ceiling</TableHead>
                  <TableHead className="text-right">Over</TableHead>
                  <TableHead className="text-right">Pull back</TableHead>
                  <TableHead className="text-right">Room</TableHead>
                  <TableHead className="text-right">In transit</TableHead>
                  <TableHead className="text-right">Send</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pack.ceilings.map((shop) => (
                  <TableRow key={shop.loc}>
                    <TableCell>{shop.name}</TableCell>
                    <TableCell className="text-right tabular-nums">{pkr.format(shop.onHand)}</TableCell>
                    <TableCell className="text-right tabular-nums">{pkr.format(shop.capacity)}</TableCell>
                    <TableCell className="text-right tabular-nums">{shop.over > 0 ? pkr.format(shop.over) : "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">{shop.pullBack > 0 ? pkr.format(shop.pullBack) : "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">{shop.room > 0 ? pkr.format(shop.room) : "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">{shop.inTransit > 0 ? pkr.format(shop.inTransit) : "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">{shop.send > 0 ? pkr.format(shop.send) : "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent></Card>
          {pack.held.length ? (
            <ul className="mt-3 text-sm text-muted-foreground list-disc pl-5 space-y-1">
              {pack.held.map((line) => (
                <li key={line}><ReadMore text={line} lines={2} /></li>
              ))}
            </ul>
          ) : null}

          <h2 className="text-base font-semibold mt-8">Transfer lanes</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {pkr.format(pack.laneCount)} moves on {pkr.format(pack.lanePieces)} pieces, unlocking{" "}
            {money(pack.laneUnlocked)} of stock and {money(pack.laneRecovered)} of sales that were trapped at the wrong
            shop. Grouped by the pair of shops, biggest value first, {pack.lanes.length} of {pack.lanesShown} lanes.
            Monday&apos;s order is on <Link href="/planning?view=moves" className="underline">Moves</Link>.
          </p>
          <Card className="mt-3 py-0"><CardContent className="px-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>From</TableHead>
                  <TableHead>To</TableHead>
                  <TableHead>Kind</TableHead>
                  <TableHead className="text-right">Pieces</TableHead>
                  <TableHead className="text-right">Unlocked</TableHead>
                  <TableHead className="text-right">Sales recovered</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pack.lanes.map((lane) => (
                  <TableRow key={`${lane.from}-${lane.to}`}>
                    <TableCell>{lane.from}</TableCell>
                    <TableCell>{lane.to}</TableCell>
                    <TableCell>{lane.type || "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">{pkr.format(lane.pieces)}</TableCell>
                    <TableCell className="text-right tabular-nums">{money(lane.unlocked)}</TableCell>
                    <TableCell className="text-right tabular-nums">{money(lane.recovered)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent></Card>

          <h2 className="text-base font-semibold mt-8">Dead stock by category</h2>
          <ReadMore
            className="mt-1 text-sm text-muted-foreground"
            lines={2}
            text={`The ${pkr.format(pack.deadDesigns)} biggest dead designs in this file: ${pkr.format(pack.deadUnits)} pieces at ${money(pack.deadValue)} of cost. The whole network counts more than that, because this file keeps only the worst of them. A design here was tried and did not sell, so it is not in the sellable number.`}
          />
          <Card className="mt-3 py-0"><CardContent className="px-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Brand</TableHead>
                  <TableHead>Category</TableHead>
                  <TableHead className="text-right">Designs</TableHead>
                  <TableHead className="text-right">Pieces</TableHead>
                  <TableHead className="text-right">Cost value</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pack.dead.map((line) => (
                  <TableRow key={`${line.brand}-${line.category}`}>
                    <TableCell>{line.brand}</TableCell>
                    <TableCell>{line.category}</TableCell>
                    <TableCell className="text-right tabular-nums">{pkr.format(line.designs)}</TableCell>
                    <TableCell className="text-right tabular-nums">{pkr.format(line.units)}</TableCell>
                    <TableCell className="text-right tabular-nums">{money(line.value)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent></Card>

          <h2 className="text-base font-semibold mt-8">Where the detail lives{" "}<Info>Each figure above is a summary of a page that lists the pieces behind it.</Info></h2>
          <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
            {DESK.map(([id, label]) => (
              <li key={id}>
                <Link href={`/planning?view=${id}`} className="underline">{label}</Link>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      <Suspense fallback={<BlockLoading label="stock corrections and what sells together" kind="table" />}>
        <Extra />
      </Suspense>
    </Shell>
  );
}

/** The two parts of the old Stock Intelligence tab that no other page has. No cost: values are at selling price without GST. */
async function Extra() {
  const data = await getPlanningExtra().catch(() => null);
  if (!data) return <Card className="mt-8"><CardContent>Stock corrections and what sells together could not be read from GTech. Try again in a minute.</CardContent></Card>;
  return (
    <>
      <h2 className="text-base font-semibold mt-8">Stock corrections, last 12 months</h2>
      <ReadMore
        className="mt-1 text-sm text-muted-foreground"
        lines={2}
        text="What GTech's stock was corrected by after counts, at each place. Short is pieces taken off the books, over is pieces added. When the two are nearly equal, pieces were usually counted under the wrong barcode, not lost. Values are at selling price without GST."
      />
      <Card className="mt-3 py-0"><CardContent className="px-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Place</TableHead>
              <TableHead className="text-right">Short, pieces</TableHead>
              <TableHead className="text-right">Short, value</TableHead>
              <TableHead className="text-right">Over, pieces</TableHead>
              <TableHead className="text-right">Over, value</TableHead>
              <TableHead className="text-right">Net pieces</TableHead>
              <TableHead className="text-right">Last correction</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.corrections.map((row) => (
              <TableRow key={row.code}>
                <TableCell>{row.name}</TableCell>
                <TableCell className="text-right tabular-nums">{pkr.format(row.short)}</TableCell>
                <TableCell className="text-right tabular-nums">{money(row.shortValue)}</TableCell>
                <TableCell className="text-right tabular-nums">{pkr.format(row.over)}</TableCell>
                <TableCell className="text-right tabular-nums">{money(row.overValue)}</TableCell>
                <TableCell className="text-right tabular-nums">{row.net > 0 ? "+" : ""}{pkr.format(row.net)}</TableCell>
                <TableCell className="text-right tabular-nums">{row.last || "—"}</TableCell>
              </TableRow>
            ))}
            {!data.corrections.length ? <TableRow><TableCell colSpan={7} className="text-muted-foreground">No corrections in this period.</TableCell></TableRow> : null}
          </TableBody>
        </Table>
      </CardContent></Card>

      <h2 className="text-base font-semibold mt-8">What sells together, last 90 days</h2>
      <ReadMore
        className="mt-1 text-sm text-muted-foreground"
        lines={2}
        text="Two categories on the same shop bill, the most common first. The share reads: of the bills with the first category, how many also had the second. Shops only, packaging left out."
      />
      <Card className="mt-3 py-0"><CardContent className="px-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>First</TableHead>
              <TableHead>Second</TableHead>
              <TableHead className="text-right">Bills with both</TableHead>
              <TableHead className="text-right">Share of first</TableHead>
              <TableHead className="text-right">Share of second</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.pairs.map((row) => (
              <TableRow key={`${row.a}-${row.b}`}>
                <TableCell>{row.a}</TableCell>
                <TableCell>{row.b}</TableCell>
                <TableCell className="text-right tabular-nums">{pkr.format(row.together)}</TableCell>
                <TableCell className="text-right tabular-nums">{row.shareA}%</TableCell>
                <TableCell className="text-right tabular-nums">{row.shareB}%</TableCell>
              </TableRow>
            ))}
            {!data.pairs.length ? <TableRow><TableCell colSpan={5} className="text-muted-foreground">No two categories share enough bills yet.</TableCell></TableRow> : null}
          </TableBody>
        </Table>
      </CardContent></Card>
    </>
  );
}
