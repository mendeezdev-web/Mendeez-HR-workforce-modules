import { REQUEST_CATEGORIES, REQUEST_STATUS, SHOPS } from "@/lib/constants";
import type { RequestRow } from "@/lib/types";
import { NavMenu } from "@/components/nav-menu";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { ReadMore } from "@/components/read-more";
import { Shell } from "@/components/shell";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireModule, shopLock } from "@/lib/access";
import { pickShop, scopedShopsOrLeave } from "@/lib/access-shops";
import { NewShopRequestForm, RequestMessage } from "@/components/request-forms";
import { getRetailRequests } from "@/lib/live/retail-requests";
import { shopByCode } from "@/lib/shops";

export const dynamic = "force-dynamic";

const REQUEST_CATEGORIES_LIST = Object.entries(REQUEST_CATEGORIES).map(([id, [label]]) => [id, label] as [string, string]);

const VIEWS = [
  ["open", "Open"],
  ["overdue", "Overdue"],
  ["urgent", "Urgent"],
  ["done", "Done"],
  ["rejected", "Not approved"],
  ["all", "All"],
] as const;

function dayLabel(iso: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return "—";
  return new Date(iso + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}

function live(row: RequestRow) {
  return row.status === "new" || row.status === "assigned";
}

function match(row: RequestRow, view: string) {
  if (view === "open") return live(row);
  if (view === "overdue") return row.overdue;
  if (view === "urgent") return live(row) && row.priority === "urgent";
  if (view === "done") return row.status === "done";
  if (view === "rejected") return row.status === "rejected" || row.status === "cancelled";
  return true;
}

function tone(row: RequestRow) {
  if (row.overdue || (live(row) && row.priority === "urgent")) return "text-red-700";
  if (row.status === "done" || row.looksFixed) return "text-emerald-700";
  if (row.status === "assigned") return "text-amber-700";
  return "";
}

function href(code: string, view: string) {
  const params = new URLSearchParams();
  params.set("shop", code);
  if (view !== "open") params.set("view", view);
  return `/outlets/requests?${params.toString()}`;
}

export default async function OutletRequestsPage({
  searchParams,
}: {
  searchParams: Promise<{ shop?: string; view?: string; page?: string; sent?: string; e?: string }>;
}) {
  const email = await requireModule("outlets");
  const raw = await searchParams;
  const locked = shopLock(email);
  const shops = await scopedShopsOrLeave(email);
  const shop = pickShop(shops, raw.shop);
  const view = VIEWS.some((item) => item[0] === raw.view) ? String(raw.view) : "open";
  const data = await getRetailRequests(false);
  const mine = data.rows.filter((row) => row.code === shop.code);
  const rows = slicePage(mine.filter((row) => match(row, view)).sort((a, b) => Number(b.overdue) - Number(a.overdue) || a.opened.localeCompare(b.opened)), readPage(raw.page));
  const open = mine.filter(live);
  const query = { shop: shop.code, view: view === "open" ? undefined : view };

  return (
    <Shell title="Requests" email={email}>
      <div className="flex flex-wrap items-center gap-3">
        {shops.length > 1 ? <NavMenu label="Shop" items={shops.map((item) => ({ href: `/outlets/requests?shop=${item.code}`, label: item.name, current: item.code === shop.code }))} /> : null}
      </div>
      <ReadMore text={`${shop.name}. Something broken, an IT fault, or something the shop needs. Maintenance findings from the daily walk are included. Finished rows are the last 60 days. The desk owners assign and close requests. Cost and phone numbers are not on this page.`} lines={3} className="mt-4 text-sm text-muted-foreground" />
      <RequestMessage flag={raw.sent ? "sent" : raw.e} />
      <NewShopRequestForm shops={shops} lockedCode={locked} defaultCode={shop.code} categories={REQUEST_CATEGORIES_LIST} />
      <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl bg-card p-4 ring-1 ring-foreground/10"><p className="text-xs uppercase tracking-wide text-muted-foreground">Open</p><p className="mt-1 text-2xl font-semibold tabular-nums">{open.length}</p></div>
        <div className="rounded-xl bg-card p-4 ring-1 ring-foreground/10"><p className="text-xs uppercase tracking-wide text-muted-foreground">Overdue</p><p className="mt-1 text-2xl font-semibold tabular-nums">{open.filter((row) => row.overdue).length}</p></div>
        <div className="rounded-xl bg-card p-4 ring-1 ring-foreground/10"><p className="text-xs uppercase tracking-wide text-muted-foreground">Urgent</p><p className="mt-1 text-2xl font-semibold tabular-nums">{open.filter((row) => row.priority === "urgent").length}</p></div>
        <div className="rounded-xl bg-card p-4 ring-1 ring-foreground/10"><p className="text-xs uppercase tracking-wide text-muted-foreground">Done in 60 days</p><p className="mt-1 text-2xl font-semibold tabular-nums">{mine.filter((row) => row.status === "done").length}</p></div>
      </div>
      <div className="mt-4">
        <NavMenu label="Show" items={VIEWS.map(([id, label]) => ({ href: href(shop.code, id), label, current: view === id }))} />
      </div>
      <p className="mt-3 text-sm text-muted-foreground">{rows.total} in this view.</p>
      <div className="mt-3 overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Request</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Who</TableHead>
              <TableHead>Due</TableHead>
              <TableHead className="text-right">Age</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.rows.map((row) => (
              <TableRow key={row.id}>
                <TableCell>
                  <span className="font-medium">{row.item}</span>
                  <span className="block text-muted-foreground">{row.categoryLabel} · {row.source === "walk" ? "Daily walk" : "Shop"}{row.priority === "urgent" ? " · Urgent" : ""}{row.qty ? ` · ${row.qty}` : ""}{row.photos ? ` · ${row.photos} photo${row.photos === 1 ? "" : "s"}` : ""}</span>
                  {row.description ? <span className="mt-1 block text-sm">{row.description}</span> : null}
                  {row.walkSeen ? <span className="mt-1 block text-xs text-muted-foreground">Seen again on the walk {row.walkSeen} time{row.walkSeen === 1 ? "" : "s"}{row.walkLast ? `, last ${dayLabel(row.walkLast)}` : ""}.</span> : null}
                  {row.reject ? <span className="mt-1 block text-sm text-red-700">{row.reject}</span> : null}
                </TableCell>
                <TableCell className={tone(row)}>{row.looksFixed && live(row) ? "Looks fixed" : REQUEST_STATUS[row.status] || row.status}{row.overdue ? <span className="block text-xs">Overdue</span> : null}</TableCell>
                <TableCell>{row.assignee || "Nobody yet"}</TableCell>
                <TableCell>{row.due ? dayLabel(row.due) : "—"}</TableCell>
                <TableCell className="text-right">{row.age}d</TableCell>
              </TableRow>
            ))}
            {!rows.total ? <TableRow><TableCell colSpan={5} className="text-muted-foreground">{view === "open" ? "Nothing is open for this shop." : "Nothing in this view."}</TableCell></TableRow> : null}
          </TableBody>
        </Table>
      </div>
      <Pager {...rows} href={(n) => pageHref("/outlets/requests", query, n)} />
    </Shell>
  );
}
