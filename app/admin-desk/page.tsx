import { REQUEST_CATEGORIES, REQUEST_FILTERS } from "@/lib/constants";
import type { RequestRow, RetailRequests } from "@/lib/types";
import Link from "next/link";
import { FieldSelect } from "@/components/field-select";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { OwnerRequestForm, RequestMessage } from "@/components/request-forms";
import { Shell } from "@/components/shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { createDeskRequest } from "@/lib/actions/admin-desk";
import { deskAccess } from "@/lib/live/admin-desk";
import { getRetailRequests, requestMatch, requestPlaces } from "@/lib/live/retail-requests";
import { listShopRequestDocs } from "@/lib/records/shop-requests";
import { requireModule } from "@/lib/access";

export const dynamic = "force-dynamic";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });
const OPEN = ["new", "assigned"];
const CARD = "rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10";

function tone(row: RequestRow) {
  if (row.overdue || (row.priority === "urgent" && OPEN.includes(row.status) && !row.looksFixed)) return "text-red-700";
  if (row.looksFixed || row.status === "done") return "text-emerald-700";
  if (row.status === "assigned" || row.backlog) return "text-amber-700";
  return "text-muted-foreground";
}

function money(value: number | null) {
  return value == null ? "" : ` · Rs ${pkr.format(value)}`;
}

type Query = { e?: string; saved?: string; sent?: string; page?: string; closed?: string; status?: string; shop?: string; cat?: string; q?: string };

// the status chips over the list: the book's own filters (lib/live/retail-requests.ts requestMatch)
const CHIPS = ["open", "new", "overdue", "urgent", "backlog", "fixed", "approval"] as const;

// The Admin and IT desk reads the same request book as Retail > Shop requests (app_shop_requests, plus the open
// maintenance findings from the daily walk), as the legacy desk did. Shops raise theirs from My Outlet > Requests.
// A book that cannot be read is said on the page, never shown as "Nothing open".
export default async function AdminDeskPage({ searchParams }: { searchParams: Promise<Query> }) {
  const email = await requireModule("admin-desk");
  const q = await searchParams;
  const access = await deskAccess(email);
  let book: RetailRequests | null = null;
  let mine: Set<string> | null = null;
  let readError = "";
  try {
    [book, mine] = await Promise.all([
      getRetailRequests(false, access.codes),
      access.ownOnly ? listShopRequestDocs().then((docs) => new Set(docs.filter((d) => String(d.created_by || "").toLowerCase() === email.toLowerCase()).map((d) => d.id))) : Promise.resolve(null),
    ]);
  } catch (e) {
    readError = e instanceof Error ? e.message : String(e);
    console.error("admin-desk: request book read failed:", readError);
  }

  const status = REQUEST_FILTERS.some((f) => f.id === q.status) ? String(q.status || "") : "";
  const places = requestPlaces().filter((p) => !access.codes || access.codes.includes(p.code));
  const shop = places.some((p) => p.code === q.shop) ? String(q.shop) : "";
  const cat = REQUEST_CATEGORIES[String(q.cat || "")] ? String(q.cat) : "";
  const search = String(q.q || "").slice(0, 80);
  const filtered = !!(status || shop || cat || search);
  const all = book ? (mine ? book.rows.filter((r) => mine!.has(r.id)) : book.rows) : [];
  const rows = all.filter((r) => requestMatch(r, { status, shop, cat, q: search }));
  const open = slicePage(rows.filter((r) => OPEN.includes(r.status)), readPage(q.page));
  const closed = slicePage(rows.filter((r) => !OPEN.includes(r.status)), readPage(q.closed));
  const categories = Object.entries(REQUEST_CATEGORIES).map(([id, [label]]) => ({ value: id, label }));
  const keep = { status: status || undefined, shop: shop || undefined, cat: cat || undefined, q: search || undefined };
  const chipHref = (id: string) => pageHref("/admin-desk", { ...keep, status: status === id ? undefined : id }, 1);

  return (
    <Shell title="Admin and IT" email={email}>
      <p className="text-sm text-muted-foreground">
        Repairs, IT faults, and admin needs from the shops, head office, the warehouse, and e-commerce, with the daily walk&apos;s open maintenance findings beside them. One list: who is on it, by when, and what was spent. Saved in the shop request book, the same list as Retail &gt; Shop requests.
        {mine ? " You see the requests you raised." : ""}
      </p>
      <RequestMessage flag={q.sent ? "sent" : q.saved ? "saved" : q.e} />
      {readError ? (
        <p className="mt-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
          The request book could not be read, so the list below is not shown. Nothing has been lost. Reload in a minute; if it keeps failing, send this to the tech team: {readError.slice(0, 240)}
        </p>
      ) : null}

      {book && !mine ? (
        <section className="mt-4 grid gap-3 sm:grid-cols-3 xl:grid-cols-5">
          {[
            ["Open", book.counts.open],
            ["New, nobody on it", book.counts.fresh],
            ["Overdue", book.counts.overdue],
            ["Done this month", book.counts.done],
            ["Spent this month", `Rs ${pkr.format(book.counts.spend)}`],
          ].map(([label, value]) => (
            <div key={String(label)} className={`${CARD} p-4`}>
              <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
            </div>
          ))}
        </section>
      ) : null}

      {book && access.owner ? (
        <OwnerRequestForm
          back="/admin-desk"
          options={book.rows
            .filter((r) => OPEN.includes(r.status) && !r.id.startsWith("W-"))
            .map((r) => ({ id: r.id, label: `${r.id} · ${r.shop} · ${r.item}` }))}
        />
      ) : null}

      {access.raisePlaces.length ? (
        <form action={createDeskRequest} className={`mt-4 ${CARD} p-4 grid gap-3 sm:grid-cols-2`}>
          <p className="text-sm font-medium sm:col-span-2">Raise a request</p>
          <FieldSelect name="place" defaultValue={access.raisePlaces[0].code} options={access.raisePlaces.map((p) => ({ value: p.code, label: p.name }))} />
          <FieldSelect name="category" defaultValue="store" options={categories} />
          <Input name="item" required minLength={3} maxLength={120} placeholder="What is broken or needed (at least 3 letters)" className="sm:col-span-2" />
          <Input name="description" maxLength={400} placeholder="More detail (optional)" className="sm:col-span-2" />
          <Input name="qty" inputMode="numeric" placeholder="Quantity (optional)" />
          <FieldSelect
            name="priority"
            defaultValue="normal"
            options={[
              { value: "urgent", label: "Urgent (fix in 1 day)" },
              { value: "normal", label: "Normal (3 days)" },
              { value: "low", label: "Low (7 days)" },
            ]}
          />
          <Button className="w-fit" type="submit">Send request</Button>
          <p className="text-xs text-muted-foreground sm:col-span-2">Who is on it, the due date and the cost are set by the desk owners from &quot;Act on a request&quot;.</p>
        </form>
      ) : null}

      {book ? (
        <>
          <nav className="mt-8 flex flex-wrap items-center gap-2 text-sm" aria-label="Filter the requests">
            {CHIPS.map((id) => (
              <Link
                key={id}
                href={chipHref(id)}
                aria-current={status === id ? "true" : undefined}
                className={status === id ? "rounded-lg bg-primary px-3 py-1.5 text-primary-foreground" : "rounded-lg px-3 py-1.5 ring-1 ring-foreground/10"}
              >
                {REQUEST_FILTERS.find((f) => f.id === id)?.label ?? id}
              </Link>
            ))}
          </nav>
          <form method="get" action="/admin-desk" className="mt-3 flex flex-wrap items-center gap-2 text-sm">
            {status ? <input type="hidden" name="status" value={status} /> : null}
            <select name="shop" defaultValue={shop} className="h-9 rounded-md border bg-background px-2">
              <option value="">Every location</option>
              {places.map((p) => <option key={p.code} value={p.code}>{p.name}</option>)}
            </select>
            <select name="cat" defaultValue={cat} className="h-9 rounded-md border bg-background px-2">
              <option value="">Every type</option>
              {categories.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
            </select>
            <Input name="q" defaultValue={search} placeholder="Search item, id, person" className="h-9 w-56" />
            <Button type="submit" size="sm" variant="outline">Show</Button>
            {filtered ? <Link href="/admin-desk" className="underline">Clear</Link> : null}
          </form>

          <h2 className="mt-6 text-sm font-medium uppercase tracking-wide text-muted-foreground">Open · {open.total}</h2>
          <ul className="mt-2 grid gap-3">
            {open.total === 0 ? <li className="text-sm text-muted-foreground">{filtered ? "Nothing open matches." : "Nothing open."}</li> : open.rows.map((r) => (
              <li key={r.id} className={`${CARD} p-4 text-sm`}>
                <p className="font-medium">{r.item}</p>
                {r.description ? <p className="mt-1">{r.description}</p> : null}
                <p className="text-muted-foreground mt-1">
                  {r.id} · {r.categoryLabel} · {r.shop}{r.qty != null ? ` · qty ${pkr.format(r.qty)}` : ""} · {r.priority} · opened {r.opened}{r.raisedBy ? ` by ${r.raisedBy}` : ""}
                </p>
                <p className={`mt-1 ${tone(r)}`}>
                  {r.statusLabel}{r.assignee ? ` · ${r.assignee}` : ""}{r.vendor ? ` · ${r.vendor}` : ""}{r.due ? ` · due ${r.due}` : ""}{r.overdue ? " · overdue" : ""}{r.backlog ? " · backlog" : ""}{r.looksFixed ? " · looks fixed on the walk" : ""}{money(r.estimate)}{r.approval ? ` · cost ${r.approval}` : ""}
                </p>
              </li>
            ))}
          </ul>
          <Pager {...open} href={(n) => pageHref("/admin-desk", { ...keep, closed: q.closed }, n)} />

          <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Closed in the last 60 days · {closed.total}</h2>
          <ul className="mt-2 grid gap-2">
            {closed.total === 0 ? <li className="text-sm text-muted-foreground">{filtered ? "Nothing closed matches." : "Nothing closed yet."}</li> : closed.rows.map((r) => (
              <li key={r.id} className={`${CARD} px-4 py-3 text-sm`}>
                {r.item} <span className="text-muted-foreground">· {r.id} · {r.statusLabel} · {r.shop}{r.assignee ? ` · ${r.assignee}` : ""}{r.closed ? ` · ${r.closed}` : ""}{money(r.cost)}{r.reject ? ` · ${r.reject}` : ""}</span>
              </li>
            ))}
          </ul>
          <Pager {...closed} href={(n) => pageHref("/admin-desk", { ...keep, page: q.page }, n, "closed")} />
        </>
      ) : null}
    </Shell>
  );
}
