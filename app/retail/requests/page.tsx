import { OPEN_REQUEST_STATUSES, REQUEST_CATEGORIES, REQUEST_FILTERS } from "@/lib/constants";
import type { RequestRow } from "@/lib/types";
import Link from "next/link";
import { NavMenu } from "@/components/nav-menu";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { Shell } from "@/components/shell";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { readAppConfig } from "@/lib/live/app-config";
import { getRetailRequests, requestMatch, requestPlaces } from "@/lib/live/retail-requests";
import { scopedCodes } from "@/lib/access-shops";

import { ReadMore } from "@/components/read-more";
import { OwnerRequestForm, RequestMessage } from "@/components/request-forms";
import { requireModule } from "@/lib/access";

export const dynamic = "force-dynamic";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });

function dayLabel(iso: string) {
  if (!iso) return "";
  return new Date(iso.slice(0, 10) + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}

function money(value: number | null) {
  return value == null ? "—" : "Rs " + pkr.format(value);
}

function tone(row: RequestRow) {
  if (row.overdue || (row.priority === "urgent" && (row.status === "new" || row.status === "assigned") && !row.looksFixed)) return "text-red-700";
  if (row.looksFixed || row.status === "done") return "text-emerald-700";
  if (row.status === "assigned" || row.backlog) return "text-amber-700";
  return "";
}

export default async function RetailRequestsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; shop?: string; cat?: string; src?: string; q?: string; page?: string; id?: string; saved?: string; e?: string }>;
}) {
  const email = await requireModule("retail");
  const query = await searchParams;
  const within = await scopedCodes(email);
  const data = await getRetailRequests(false, within ?? null);
  const owners = ((await readAppConfig<{ owners?: string[] }>("requests_config"))?.owners || []).map((o) => String(o).toLowerCase());
  const isDeskOwner = owners.includes(email.toLowerCase());
  const status = REQUEST_FILTERS.some((item) => item.id === query.status) ? String(query.status || "") : "";
  const shop = requestPlaces().some((place) => place.code === query.shop && (!within || within.includes(place.code))) ? String(query.shop) : "";
  const cat = REQUEST_CATEGORIES[String(query.cat || "")] ? String(query.cat) : "";
  const src = query.src === "shop" || query.src === "walk" ? query.src : "";
  const q = String(query.q || "").slice(0, 80);
  const matched = data.rows.filter((row) => requestMatch(row, { status, shop, cat, src, q }));
  const page = slicePage(matched, readPage(query.page));
  const focus = data.rows.find((row) => row.id === query.id) || page.rows.find((row) => row.id === query.id) || null;
  const keep = { status: status || undefined, shop: shop || undefined, cat: cat || undefined, src: src || undefined, q: q || undefined, id: focus ? focus.id : undefined };
  const href = (next: { status?: string; shop?: string; cat?: string; src?: string; id?: string }) => {
    const params = new URLSearchParams();
    const nextStatus = next.status !== undefined ? next.status : status;
    const nextShop = next.shop !== undefined ? next.shop : shop;
    const nextCat = next.cat !== undefined ? next.cat : cat;
    const nextSrc = next.src !== undefined ? next.src : src;
    if (nextStatus) params.set("status", nextStatus);
    if (nextShop) params.set("shop", nextShop);
    if (nextCat) params.set("cat", nextCat);
    if (nextSrc) params.set("src", nextSrc);
    if (q) params.set("q", q);
    if (next.id) params.set("id", next.id);
    const text = params.toString();
    return text ? `/retail/requests?${text}` : "/retail/requests";
  };
  const csv = (() => {
    const params = new URLSearchParams();
    if (status) params.set("status", status);
    if (shop) params.set("shop", shop);
    if (cat) params.set("cat", cat);
    if (src) params.set("src", src);
    if (q) params.set("q", q);
    params.set("all", "1");
    return `/retail/requests/export?${params.toString()}`;
  })();

  return (
    <Shell title="Shop requests" email={email}>
      <div className="flex flex-wrap items-center gap-3">
        <Link href={csv} className="text-sm underline">Download CSV</Link>
      </div>
      <ReadMore text="Repairs, IT faults, and shop supplies, plus maintenance findings from the daily walk. Shops send requests from their own Requests page. The desk owners assign, finish or decline them below. Finished rows here are the last 60 days." lines={3} className="mt-3 text-sm text-muted-foreground" />
      <RequestMessage flag={query.saved ? "saved" : query.e} />
      {isDeskOwner ? (
        <OwnerRequestForm
          options={data.rows
            .filter((row) => (row.status === "new" || row.status === "assigned") && !row.id.startsWith("W-"))
            .map((row) => ({ id: row.id, label: `${row.id} · ${row.shop} · ${row.item}` }))}
        />
      ) : null}

      <div className="mt-4 grid gap-3 sm:grid-cols-3 xl:grid-cols-5">
        {[
          ["open", "Open", data.counts.open],
          ["new", "New, nobody on it", data.counts.fresh],
          ["assigned", "Assigned", data.counts.assigned],
          ["overdue", "Overdue", data.counts.overdue],
          ["urgent", "Urgent", data.counts.urgent],
        ].map(([id, label, value]) => (
          <Link key={String(id)} href={href({ status: status === id ? "" : String(id) })} className={status === id ? "rounded-xl bg-primary p-4 text-primary-foreground" : "rounded-xl bg-card p-4 ring-1 ring-foreground/10"}>
            <p className="text-xs uppercase tracking-wide opacity-70">{label}</p>
            <p className="mt-1 text-2xl font-semibold">{value}</p>
          </Link>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap gap-3 text-sm">
        {data.counts.backlog ? <Link href={href({ status: status === "backlog" ? "" : "backlog" })} className="underline">Backlog to sort {data.counts.backlog}</Link> : null}
        {data.counts.fixed ? <Link href={href({ status: status === "fixed" ? "" : "fixed" })} className="underline">Looks fixed, close it {data.counts.fixed}</Link> : null}
        {data.counts.approvals ? <Link href={href({ status: status === "approval" ? "" : "approval" })} className="underline">Cost to approve {data.counts.approvals}</Link> : null}
        <Link href={href({ status: status === "done" ? "" : "done" })} className="underline">Done this month {data.counts.done}</Link>
        <span className="text-muted-foreground">Spent this month {money(data.counts.spend)}</span>
      </div>

      <h2 className="mt-8 text-sm font-medium">By location</h2>
      <div className="mt-3 overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Location</TableHead>
              <TableHead className="text-right">Open</TableHead>
              <TableHead className="text-right">Overdue</TableHead>
              <TableHead className="text-right">Urgent</TableHead>
              <TableHead className="text-right">Done this month</TableHead>
              <TableHead className="text-right">Spent this month</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {[...data.places].sort((a, b) => b.overdue - a.overdue || b.open - a.open).map((place) => (
              <TableRow key={place.code} className={place.code === shop ? "bg-muted" : undefined}>
                <TableCell><Link href={href({ shop: place.code === shop ? "" : place.code })} className="underline">{place.name}</Link></TableCell>
                <TableCell className="text-right">{place.open}</TableCell>
                <TableCell className={`text-right ${place.overdue ? "font-medium text-red-700" : ""}`}>{place.overdue}</TableCell>
                <TableCell className="text-right">{place.urgent}</TableCell>
                <TableCell className="text-right">{place.done}</TableCell>
                <TableCell className="text-right">{money(place.spend)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <form action="/retail/requests" className="mt-6 flex flex-wrap items-center gap-2">
        {status ? <input type="hidden" name="status" value={status} /> : null}
        {shop ? <input type="hidden" name="shop" value={shop} /> : null}
        <NavMenu
          label="Category"
          items={[{ href: href({ cat: "" }), label: "All categories", current: !cat }, ...Object.entries(REQUEST_CATEGORIES).map(([key, value]) => ({ href: href({ cat: key }), label: value[0], current: key === cat }))]}
        />
        <NavMenu
          label="Source"
          items={[
            { href: href({ src: "" }), label: "Shop requests and walk findings", current: !src },
            { href: href({ src: "shop" }), label: "Shop requests only", current: src === "shop" },
            { href: href({ src: "walk" }), label: "Walk findings only", current: src === "walk" },
          ]}
        />
        <input name="q" defaultValue={q} placeholder="Search" className="rounded-lg border bg-background px-3 py-1.5 text-sm" />
        <Button type="submit" variant="outline" size="sm">Search</Button>
      </form>
      {status === "backlog" ? <ReadMore text="Found by the daily walk before this inbox started. They are not overdue until someone is put on them." lines={2} className="mt-3 text-sm text-muted-foreground" /> : null}
      {status === "fixed" ? <ReadMore text="A later walk photo shows these fixed. They still need to be marked done." lines={2} className="mt-3 text-sm text-muted-foreground" /> : null}

      <div className="mt-3 overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Location</TableHead>
              <TableHead>What</TableHead>
              <TableHead>Category</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Opened</TableHead>
              <TableHead>With</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {page.rows.map((row) => (
              <TableRow key={row.id} className={row.id === focus?.id ? "bg-muted" : undefined}>
                <TableCell>{row.shop}</TableCell>
                <TableCell>
                  <Link href={href({ id: row.id === focus?.id ? "" : row.id })} className="font-medium underline">{row.item}</Link>
                  <div className="text-xs text-muted-foreground">{row.source === "walk" ? "From the daily walk" : row.id}{row.qty ? ` · qty ${row.qty}` : ""}{row.overdue ? " · overdue" : ""}{row.priority === "urgent" && !row.looksFixed ? " · urgent" : ""}</div>
                </TableCell>
                <TableCell>{row.categoryLabel}</TableCell>
                <TableCell className={tone(row)}>{row.looksFixed ? "Looks fixed" : row.backlog ? "Backlog" : row.statusLabel}</TableCell>
                <TableCell>{dayLabel(row.opened)}{OPEN_REQUEST_STATUSES.includes(row.status) ? <div className="text-xs text-muted-foreground">{row.age}d open</div> : null}</TableCell>
                <TableCell>{row.assignee || "—"}{row.due && row.status === "assigned" ? <div className="text-xs text-muted-foreground">by {dayLabel(row.due)}</div> : null}</TableCell>
              </TableRow>
            ))}
            {!page.total ? <TableRow><TableCell colSpan={6}>Nothing here.</TableCell></TableRow> : null}
          </TableBody>
        </Table>
      </div>
      <Pager {...page} href={(n) => pageHref("/retail/requests", keep, n)} />

      {focus ? (
        <div className="mt-4 rounded-xl bg-card p-4 ring-1 ring-foreground/10">
          <p className="font-medium">{focus.item}</p>
          <p className="mt-1 text-sm text-muted-foreground">{focus.shop} · {focus.categoryLabel} · {focus.statusLabel}{focus.raisedBy ? ` · raised by ${focus.raisedBy}` : ""}</p>
          {focus.description && focus.description !== focus.item ? <ReadMore text={focus.description} lines={3} className="mt-3 text-sm" /> : null}
          <ReadMore
            lines={3}
            className="mt-3 text-sm text-muted-foreground"
            text={[
              focus.photos ? `${focus.photos} photo${focus.photos === 1 ? "" : "s"} on file` : "",
              focus.vendor ? `Vendor ${focus.vendor}` : "",
              focus.estimate != null && focus.status !== "done" ? `Estimate ${money(focus.estimate)}` : "",
              focus.cost != null ? `Cost ${money(focus.cost)}` : "",
              focus.approval === "pending" ? "Cost waiting for approval" : "",
              focus.approval === "rejected" ? "Cost not approved" : "",
              focus.approval === "approved" ? "Cost approved" : "",
              focus.walkSeen ? `Seen again ${focus.walkSeen}` : "",
              focus.walkLast ? `Last seen ${dayLabel(focus.walkLast)}` : "",
              focus.cameBack ? "Came back" : "",
              focus.reopened ? "Reopened" : "",
              focus.reject ? `Not approved: ${focus.reject}` : "",
            ].filter(Boolean).join(" · ") || "No further detail."}
          />
          {focus.approvalNote ? <ReadMore text={focus.approvalNote} lines={3} className="mt-2 text-sm" /> : null}
          {focus.history.length ? (
            <ul className="mt-3 space-y-1 text-sm text-muted-foreground">
              {focus.history.map((entry, index) => <li key={entry.at + index}>{entry.at.slice(5)} · {entry.name} {entry.action}{entry.note ? `: ${entry.note}` : ""}</li>)}
            </ul>
          ) : null}
        </div>
      ) : null}
    </Shell>
  );
}

