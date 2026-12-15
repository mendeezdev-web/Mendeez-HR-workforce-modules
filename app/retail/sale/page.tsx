import type { RetailSale, SaleShop } from "@/lib/types";
import { person, requireModule } from "@/lib/access";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { SaleBoard } from "@/components/sale-board";
import { ReadMore } from "@/components/read-more";
import { Shell } from "@/components/shell";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { dbConfigured } from "@/lib/api/gtech";
import { getRetailSale } from "@/lib/live/retail-sale";
import { scopedCodes } from "@/lib/access-shops";

export const dynamic = "force-dynamic";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });
const num = new Intl.NumberFormat("en-PK");

function money(value: number | null) {
  if (value == null) return "—";
  return "Rs " + pkr.format(Math.round(value));
}

function rate(value: number | null) {
  return value == null ? "—" : value + "%";
}

function tone(value: number | null) {
  if (value == null) return "";
  return value >= 100 ? "text-emerald-700" : value >= 85 ? "text-amber-700" : "text-red-700";
}

export default async function RetailSalePage({
  searchParams,
}: {
  searchParams: Promise<{ area?: string; day?: string }>;
}) {
  const email = await requireModule("retail");
  const q = await searchParams;
  let error = "";
  let data: RetailSale | null = null;
  if (!dbConfigured()) error = "The database login is not set.";
  else {
    try {
      data = await getRetailSale(await scopedCodes(email, true));
      if (!data) error = "The sale setup is missing.";
    } catch (e) {
      error = e instanceof Error && e.message === "missing-db-env" ? "The database login is not set." : "GTech did not answer.";
    }
  }
  // A regional manager opens on their own territory, as the old board did; "All shops" is then ?area=all.
  const me = person(email);
  const own = me?.role === "regional_manager" && me.territory && data?.territories.some((row) => row.key === me.territory) ? me.territory : "";
  const asked = q.area === "all" ? "" : data?.territories.some((row) => row.key === q.area) ? String(q.area) : null;
  const area = asked ?? own;
  const href = (next: string) => (next ? `/retail/sale?area=${next}` : own ? "/retail/sale?area=all" : "/retail/sale");

  return (
    <Shell title={data?.name || "Red November"} email={email}>
      {error ? <p className="mt-4 rounded-xl bg-card p-4 text-sm text-card-foreground ring-1 ring-foreground/10">{error}</p> : null}
      {data ? <SaleBoard data={data} area={area} href={href} /> : null}
      {data ? <More data={data} area={area} areaParam={area || (own ? "all" : "")} dayPage={readPage(q.day)} /> : null}
    </Shell>
  );
}

/** What the new board adds after the old layout: the morning calls, the day list in figures, and the week's visits. */
function More({ data, area, areaParam, dayPage }: { data: RetailSale; area: string; areaParam: string; dayPage: number }) {
  const shops = area ? data.shops.filter((shop) => shop.territory === area) : data.shops;
  const days = slicePage(data.days, dayPage);
  return (
    <>
      <Morning shops={shops} preview={data.preview} />
      <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">All shops, day by day in figures</h2>
      <div className="mt-2 overflow-x-auto rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10">
        <Table>
          <TableHeader>
            <TableRow>
              {["Day", "Sales", "Target", "Of target", "Bills"].map((head, index) => (
                <TableHead key={head} className={index ? "text-right" : undefined}>{head}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {days.rows.map((row) => {
              const hit = row.target ? pctOf(row.net, row.target) : null;
              return (
                <TableRow key={row.day}>
                  <TableCell>{row.day}</TableCell>
                  <TableCell className="text-right">{money(row.net)}</TableCell>
                  <TableCell className="text-right">{money(row.target)}</TableCell>
                  <TableCell className={`text-right ${tone(hit)}`}>{rate(hit)}</TableCell>
                  <TableCell className="text-right">{num.format(row.bills)}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
      <Pager {...days} href={(n) => pageHref("/retail/sale", { area: areaParam || undefined }, n, "day")} />
      {data.visits.length ? (
        <>
          <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">This week’s visits</h2>
          <ReadMore text={`Every shop at least once. The shops furthest behind their pace get a second visit${data.preview ? ", and before launch the biggest targets do" : ""}. A second visit is not the next day.`} lines={2} className="mt-1 text-sm text-muted-foreground" />
          <div className="mt-2 overflow-x-auto rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10">
            <Table>
              <TableHeader>
                <TableRow>
                  {["Area", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((head, index) => (
                    <TableHead key={head} className={index ? undefined : undefined}>{head}</TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.visits.map((row) => (
                  <TableRow key={row.area}>
                    <TableCell>{row.area}</TableCell>
                    {row.days.map((name, index) => <TableCell key={row.area + index}>{name}</TableCell>)}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      ) : null}
      <ReadMore text="Online is orders typed into the till system. Sunday’s orders are usually entered on Monday, so one online day can look empty while the month total holds. The online page is the Shopify total." lines={3} className="mt-4 text-sm text-muted-foreground" />
    </>
  );
}

function Morning({ shops, preview }: { shops: SaleShop[]; preview: boolean }) {
  if (preview) return null;
  const lines: { weight: number; text: string }[] = [];
  for (const shop of shops) {
    if (shop.yesterday.pct != null && shop.yesterday.pct < 85) {
      lines.push({ weight: 3, text: `${shop.name}: yesterday ${money(shop.yesterday.net)} against ${money(shop.yesterday.target)} (${shop.yesterday.pct}%). Call the manager about what went wrong and the plan for today.` });
    }
    if (shop.month.pace != null && shop.month.pace < 90) {
      lines.push({ weight: 2, text: `${shop.name}: ${shop.month.pace}% of the month’s pace. Needs ${money(shop.month.need)} a day from here.` });
    }
  }
  lines.sort((a, b) => b.weight - a.weight);
  return (
    <>
      <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">This morning</h2>
      {lines.length ? (
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
          {lines.slice(0, 12).map((line) => <li key={line.text}>{line.text}</li>)}
        </ul>
      ) : <p className="mt-2 text-sm text-emerald-700">Nothing urgent on pace.</p>}
    </>
  );
}





function pctOf(part: number, whole: number) {
  return whole > 0 ? Math.round((100 * part) / whole) : null;
}
