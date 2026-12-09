import type { Tile } from "@/lib/types";
import Link from "next/link";
import { Shell } from "@/components/shell";
import { ReadMore } from "@/components/read-more";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { getPlanningReports } from "@/lib/live/planning-reports";
import { requireModule } from "@/lib/access";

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

const DESK: [string, string][] = [
  ["command", "Stock command"],
  ["moves", "Moves"],
  ["restock", "Restock"],
  ["slow", "Slow movers"],
  ["through", "Sell-through"],
  ["daily", "Daily sales"],
  ["sizes", "Size sets"],
  ["sourcing", "Sourcing"],
];

export default async function PlanningReportsPage() {
  const email = await requireModule("planning");
  const data = await getPlanningReports();
  const pack = "tiles" in data && !data.error ? data : null;

  return (
    <Shell title="Planning reports" email={email}>
      <ReadMore
        className="text-sm text-muted-foreground"
        lines={2}
        text={`The money side of the planning desk, saved ${pack?.refreshed || "earlier"}. Every other planning page counts pieces; this one puts rupees on the same picture for head office: what is dead, what is stuck in a markdown, what clearance can recover, and what the transfers are worth. The figures come from the planning snapshot, not from the ledger, and nothing here writes to GTech.`}
      />
      {data.error ? (
        <p className="mt-4 rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 p-4 text-sm">{data.error}</p>
      ) : null}
      {pack ? (
        <>
          <section className="grid grid-cols-2 md:grid-cols-4 gap-3 mt-4">
            {pack.tiles.map((tile) => (
              <div key={tile.label} className="rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 p-4">
                <p className="text-xs uppercase tracking-wide text-muted-foreground">{tile.label}</p>
                <p className="text-xl font-semibold mt-1 tabular-nums">{value(tile)}</p>
                <ReadMore className="text-xs text-muted-foreground mt-1" lines={2} text={tile.note} />
              </div>
            ))}
          </section>

          <h2 className="text-base font-semibold mt-8">Every shop against its ceiling</h2>
          <ReadMore
            className="mt-1 text-sm text-muted-foreground"
            lines={2}
            text="The ceiling is the pieces a shop should carry. Over is what sits above it, and the pull is held to whole colour sets so a shop does not end up with odd sizes. Room is what the shop can still take before its ceiling, and send is what the last restock pass would give it."
          />
          <div className="mt-3 rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 overflow-x-auto">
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
          </div>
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
          <div className="mt-3 rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 overflow-x-auto">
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
          </div>

          <h2 className="text-base font-semibold mt-8">Dead stock by category</h2>
          <ReadMore
            className="mt-1 text-sm text-muted-foreground"
            lines={2}
            text={`The ${pkr.format(pack.deadDesigns)} biggest dead designs in this file: ${pkr.format(pack.deadUnits)} pieces at ${money(pack.deadValue)} of cost. The whole network counts more than that, because this file keeps only the worst of them. A design here was tried and did not sell, so it is not in the sellable number.`}
          />
          <div className="mt-3 rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 overflow-x-auto">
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
          </div>

          <h2 className="text-base font-semibold mt-8">Where the detail lives</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Each figure above is a summary of a page that lists the pieces behind it.
          </p>
          <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
            {DESK.map(([id, label]) => (
              <li key={id}>
                <Link href={`/planning?view=${id}`} className="underline">{label}</Link>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </Shell>
  );
}
