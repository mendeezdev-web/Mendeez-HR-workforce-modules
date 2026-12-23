import { MOVES_FLAGS } from "@/lib/constants";
import type { MoveFlag } from "@/lib/types";
import Link from "next/link";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { ReadMore } from "@/components/read-more";
import { Shell } from "@/components/shell";
import { LinkTabs } from "@/components/link-tabs";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getRetailMoves, scopedMoves } from "@/lib/live/retail-moves";
import { shopByCode } from "@/lib/shops";
import { scopedCodes } from "@/lib/access-shops";
import { requireModule } from "@/lib/access";

export const dynamic = "force-dynamic";

const num = new Intl.NumberFormat("en-PK");

function dayLabel(iso: string) {
  if (!iso) return "";
  return new Date(iso.slice(0, 10) + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

function savedLabel(stamp: string) {
  const day = stamp.slice(0, 10);
  const time = stamp.slice(11, 16);
  return day ? `${dayLabel(day)}${time ? " " + time : ""}` : stamp;
}

function flagLabel(flag: MoveFlag) {
  if (flag === "stuck") return "Stuck";
  if (flag === "watch") return "Watch";
  return "In transit";
}

function flagTone(flag: MoveFlag) {
  if (flag === "stuck") return "text-red-700";
  if (flag === "watch") return "text-amber-700";
  return "text-muted-foreground";
}

export default async function RetailMovesPage({
  searchParams,
}: {
  searchParams: Promise<{ flag?: string; shop?: string; page?: string; ledger?: string }>;
}) {
  const email = await requireModule("retail");
  const query = await searchParams;
  const within = await scopedCodes(email);
  const full = await getRetailMoves();
  const data = within ? scopedMoves(full, within) : full;
  const flag = MOVES_FLAGS.some((item) => item.id === query.flag) ? (query.flag as MoveFlag) : "";
  const shop = shopByCode(String(query.shop || ""))?.code || data.shops.find((item) => item.transfers)?.code || data.shops[0]?.code || "";
  const air = flag ? data.air.filter((row) => row.flag === flag) : data.air;
  const airSlice = slicePage(air, readPage(query.page));
  const ledgerRows = data.ledger[shop] || [];
  const ledgerSlice = slicePage(ledgerRows, readPage(query.ledger));
  const shopRow = data.shops.find((item) => item.code === shop);
  const keep = {
    flag: flag || undefined,
    shop: shop || undefined,
    page: airSlice.page > 1 ? String(airSlice.page) : undefined,
    ledger: ledgerSlice.page > 1 ? String(ledgerSlice.page) : undefined,
  };
  const href = (next: { flag?: string; shop?: string }) => {
    const params = new URLSearchParams();
    const nextFlag = next.flag !== undefined ? next.flag : flag;
    const nextShop = next.shop !== undefined ? next.shop : shop;
    if (nextFlag) params.set("flag", nextFlag);
    if (nextShop) params.set("shop", nextShop);
    if (next.shop === undefined && keep.ledger) params.set("ledger", keep.ledger);
    if (next.flag === undefined && keep.page) params.set("page", keep.page);
    const text = params.toString();
    return text ? `/retail/moves?${text}` : "/retail/moves";
  };

  return (
    <Shell title="Stock moves" email={email}>
      <ReadMore
        text="A transfer left the sender and the destination has not marked it received, so the pieces are still in the air. Chase the shop. Marking it received still happens on the current dashboard. Oldest first, last 365 days. In transit is 3 days or less, watch is 4 to 14 days, and stuck is 15 days or more."
        lines={3}
        className="mt-3 text-sm text-muted-foreground"
      />
      {data.airSaved ? (
        <ReadMore text={`Saved ${savedLabel(data.airSaved)}. A transfer received after that can still appear here.`} lines={2} className="mt-2 text-sm text-muted-foreground" />
      ) : null}
      {data.error ? (
        <Card className="mt-4">
          <CardContent>
            <ReadMore text={data.error} lines={2} />
          </CardContent>
        </Card>
      ) : null}

      <div className="mt-4 grid gap-3 sm:grid-cols-3 xl:grid-cols-6">
        <Link href={href({ flag: "" })} className="rounded-xl">
          <Card className={flag ? "h-full" : "h-full bg-primary text-primary-foreground ring-0"}>
            <CardContent>
              <p className="text-xs uppercase tracking-wide opacity-70">In the air</p>
              <p className="mt-1 text-2xl font-semibold">{num.format(data.counts.stis)}</p>
            </CardContent>
          </Card>
        </Link>
        {MOVES_FLAGS.map((item) => (
          <Link key={item.id} href={href({ flag: flag === item.id ? "" : item.id })} className="rounded-xl">
            <Card className={flag === item.id ? "h-full bg-primary text-primary-foreground ring-0" : "h-full"}>
              <CardContent>
                <p className="text-xs uppercase tracking-wide opacity-70">{item.label}</p>
                <p className="mt-1 text-2xl font-semibold">{num.format(data.counts[item.id])}</p>
              </CardContent>
            </Card>
          </Link>
        ))}
        <Card>
          <CardContent>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Pieces</p>
            <p className="mt-1 text-2xl font-semibold">{num.format(data.counts.units)}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Oldest</p>
            <p className="mt-1 text-2xl font-semibold">{data.counts.oldest ? `${num.format(data.counts.oldest)} days` : "—"}</p>
          </CardContent>
        </Card>
      </div>

      <div className="mt-6 overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>STI</TableHead>
              <TableHead>Issued</TableHead>
              <TableHead className="text-right">Age</TableHead>
              <TableHead>From</TableHead>
              <TableHead>To</TableHead>
              <TableHead className="text-right">Pieces</TableHead>
              <TableHead>Flag</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {airSlice.rows.map((row) => (
              <TableRow key={row.issue}>
                <TableCell>{row.issue}</TableCell>
                <TableCell>{dayLabel(row.date)}</TableCell>
                <TableCell className="text-right">{num.format(row.age)}</TableCell>
                <TableCell>{row.from}</TableCell>
                <TableCell>{row.to}</TableCell>
                <TableCell className="text-right">{num.format(row.units)}</TableCell>
                <TableCell className={flagTone(row.flag)}>{flagLabel(row.flag)}</TableCell>
              </TableRow>
            ))}
            {!airSlice.total ? (
              <TableRow>
                <TableCell colSpan={7} className="text-muted-foreground">Nothing in the air.</TableCell>
              </TableRow>
            ) : null}
          </TableBody>
        </Table>
      </div>
      <Pager {...airSlice} href={(n) => pageHref("/retail/moves", { flag: flag || undefined, shop: shop || undefined, ledger: keep.ledger }, n)} />

      <h2 className="mt-8 text-sm font-medium">One shop</h2>
      <ReadMore
        text={`Every transfer touching this shop over the last 120 days, newest first, the latest 200. Received pieces minus issued pieces is the net.${data.ledgerSaved ? ` Saved ${savedLabel(data.ledgerSaved)}.` : ""}`}
        lines={2}
        className="mt-2 text-sm text-muted-foreground"
      />
      {data.shops.length ? (
        <LinkTabs
          label="Shop"
          className="mt-3"
          items={data.shops.map((item) => ({ href: href({ shop: item.code }), label: item.name, current: item.code === shop }))}
        />
      ) : null}
      {shopRow ? (
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <Card>
            <CardContent>
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Received</p>
              <p className="mt-1 text-2xl font-semibold">{num.format(shopRow.received)}</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent>
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Issued</p>
              <p className="mt-1 text-2xl font-semibold">{num.format(shopRow.issued)}</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent>
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Net</p>
              <p className="mt-1 text-2xl font-semibold">{(shopRow.received - shopRow.issued >= 0 ? "+" : "") + num.format(shopRow.received - shopRow.issued)}</p>
              <p className="mt-1 text-xs text-muted-foreground">{num.format(shopRow.transfers)} transfers</p>
            </CardContent>
          </Card>
        </div>
      ) : null}
      <div className="mt-4 overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Date</TableHead>
              <TableHead>STI</TableHead>
              <TableHead>Direction</TableHead>
              <TableHead>Other side</TableHead>
              <TableHead className="text-right">Pieces</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {ledgerSlice.rows.map((row, index) => (
              <TableRow key={`${row.issue}-${row.dir}-${index}`}>
                <TableCell>{dayLabel(row.date)}</TableCell>
                <TableCell>{row.issue}</TableCell>
                <TableCell className={row.dir === "in" ? "text-emerald-700" : "text-amber-700"}>{row.dir === "in" ? "In" : "Out"}</TableCell>
                <TableCell>{row.other}</TableCell>
                <TableCell className="text-right">{num.format(row.units)}</TableCell>
              </TableRow>
            ))}
            {!ledgerSlice.total ? (
              <TableRow>
                <TableCell colSpan={5} className="text-muted-foreground">No transfers recorded.</TableCell>
              </TableRow>
            ) : null}
          </TableBody>
        </Table>
      </div>
      <Pager {...ledgerSlice} href={(n) => pageHref("/retail/moves", { flag: flag || undefined, shop: shop || undefined, page: keep.page }, n, "ledger")} />
    </Shell>
  );
}
