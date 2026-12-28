import { Info } from "@/components/info";
import { CHIPS, OPEN_REQUEST_STATUSES, REQUEST_CATEGORIES, REQUEST_FILTERS } from "@/lib/constants";
import type { AdminDeskQuery, RetailRequests } from "@/lib/types";
import Link from "next/link";
import { FieldSelect } from "@/components/field-select";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { RequestCard } from "@/components/request-dialog";
import { OwnerRequestForm, RequestMessage } from "@/components/request-forms";
import { Shell } from "@/components/shell";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { createDeskRequest } from "@/lib/actions/admin-desk";
import { canActOnRequests, deskAccess } from "@/lib/live/admin-desk";
import { getRetailRequests, requestMatch, requestPlaces } from "@/lib/live/retail-requests";
import { listShopRequestDocs } from "@/lib/records/shop-requests";
import { requireModule, shopLock } from "@/lib/access";
import { userMessage } from "@/lib/services/errors";
import { usesExpenses, waitingCount } from "@/lib/services/admin-expenses";
import { opensPettySheets } from "@/lib/services/petty-sheets";

export const dynamic = "force-dynamic";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });

// The Admin and IT desk reads the same request book as Retail > Shop requests (app_shop_requests, plus the open
// maintenance findings from the daily walk), as the legacy desk did. Shops raise theirs from My Outlet > Requests.
// A book that cannot be read is said on the page, never shown as "Nothing open".
export default async function AdminDeskPage({ searchParams }: { searchParams: Promise<AdminDeskQuery> }) {
  const email = await requireModule("admin-desk");
  const q = await searchParams;
  const access = await deskAccess(email);
  const canAct = await canActOnRequests(email);
  // the admin expense sheet (bug doc tab 78): entries still waiting for approval
  const expenses = usesExpenses(email) ? await waitingCount() : null;
  let book: RetailRequests | null = null;
  let mine: Set<string> | null = null;
  let readError = "";
  try {
    [book, mine] = await Promise.all([
      getRetailRequests(false, access.codes),
      access.ownOnly ? listShopRequestDocs().then((docs) => new Set(docs.filter((d) => String(d.created_by || "").toLowerCase() === email.toLowerCase()).map((d) => d.id))) : Promise.resolve(null),
    ]);
  } catch (e) {
    readError = userMessage(e, "Something went wrong. Try again in a minute.");
    console.error("admin-desk: request book read failed:", readError);
  }

  const status = REQUEST_FILTERS.some((f) => f.id === q.status) ? String(q.status || "") : "";
  const places = requestPlaces().filter((p) => !access.codes || access.codes.includes(p.code));
  const shop = places.some((p) => p.code === q.shop) ? String(q.shop) : "";
  const cat = REQUEST_CATEGORIES[String(q.cat || "")] ? String(q.cat) : "";
  const search = String(q.q || "").slice(0, 80);
  const filtered = !!(status || shop || cat || search);
  const shopLogin = !!shopLock(email);
  const seen = book ? (mine ? book.rows.filter((r) => mine!.has(r.id)) : book.rows) : [];
  // what a repair costs and who is paid for it is for head office: taken out here, before the rows reach the browser
  const all = shopLogin ? seen.map((r) => ({ ...r, vendor: "", estimate: null, cost: null, approval: "", approvalNote: "", history: r.history.map((h) => (/\bRs\b/i.test(h.note) ? { ...h, note: "" } : h)) })) : seen;
  const rows = all.filter((r) => requestMatch(r, { status, shop, cat, q: search }));
  const open = slicePage(rows.filter((r) => OPEN_REQUEST_STATUSES.includes(r.status)), readPage(q.page));
  const closed = slicePage(rows.filter((r) => !OPEN_REQUEST_STATUSES.includes(r.status)), readPage(q.closed));
  const categories = Object.entries(REQUEST_CATEGORIES).map(([id, [label]]) => ({ value: id, label }));
  const keep = { status: status || undefined, shop: shop || undefined, cat: cat || undefined, q: search || undefined };
  const chipHref = (id: string) => pageHref("/admin-desk", { ...keep, status: status === id ? undefined : id }, 1);

  return (
    <Shell title="Admin and IT" email={email} info={<>Repairs, IT faults, and admin needs from the shops, head office, the warehouse, and e-commerce, with the daily walk&apos;s open maintenance findings beside them. One list: who is on it, by when, and what was spent. Saved in the shop request book, the same list as Retail &gt; Shop requests. {mine ? " You see the requests you raised." : ""}</>}>
      
      {opensPettySheets(email) ? (
        <p className="mt-2">
          <Link href="/admin-desk/petty-cash" className={buttonVariants({ variant: "outline", size: "sm" })}>Petty Cash</Link>
        </p>
      ) : null}
      {expenses ? (
        <p className="mt-2 flex flex-wrap items-center gap-2 text-sm">
          <Link href="/admin-desk/expenses" className={buttonVariants({ variant: "outline", size: "sm" })}>Expense sheet</Link>
          {expenses.n ? <span className="text-muted-foreground">{expenses.n} waiting for Ata Sb · Rs {pkr.format(expenses.amount)}</span> : null}
        </p>
      ) : null}
      <RequestMessage flag={q.sent ? "sent" : q.saved ? "saved" : q.e} />
      {readError ? (
        <Alert variant="error" className="mt-3">
          <AlertDescription className="text-inherit">
            The request book could not be read, so the list below is not shown. Nothing has been lost. Reload in a minute; if it keeps failing, send this to the tech team: {readError.slice(0, 240)}
          </AlertDescription>
        </Alert>
      ) : null}

      {book && !mine ? (
        <section className="mt-4 grid gap-3 sm:grid-cols-3 xl:grid-cols-5">
          {[
            ["Open", book.counts.open],
            ["New, nobody on it", book.counts.fresh],
            ["Overdue", book.counts.overdue],
            ["Done this month", book.counts.done],
            ...(shopLogin ? [] : [["Spent this month", `Rs ${pkr.format(book.counts.spend)}`]]),
          ].map(([label, value]) => (
            <Card key={String(label)}>
              <CardContent>
                <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
                <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
              </CardContent>
            </Card>
          ))}
        </section>
      ) : null}

      {book && access.owner ? (
        <OwnerRequestForm
          back="/admin-desk"
          options={book.rows
            .filter((r) => OPEN_REQUEST_STATUSES.includes(r.status) && !r.id.startsWith("W-"))
            .map((r) => ({ id: r.id, label: `${r.id} · ${r.shop} · ${r.item}` }))}
        />
      ) : null}

      {access.raisePlaces.length ? (
        <Card className="mt-4">
          <CardContent>
        <form action={createDeskRequest} className="grid gap-3 sm:grid-cols-2">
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
          <p className="text-xs text-muted-foreground sm:col-span-2"><Info label="How this works">Who is on it, the due date and the cost are set by the desk owners from &quot;Act on a request&quot;.</Info></p>
        </form>
          </CardContent>
        </Card>
      ) : null}

      {book ? (
        <>
          <nav className="mt-8 flex flex-wrap items-center gap-2 text-sm" aria-label="Filter the requests">
            {CHIPS.map((id) => (
              <Link
                key={id}
                href={chipHref(id)}
                aria-current={status === id ? "true" : undefined}
                className={buttonVariants({ variant: status === id ? "default" : "outline" })}
              >
                {REQUEST_FILTERS.find((f) => f.id === id)?.label ?? id}
              </Link>
            ))}
          </nav>
          <form method="get" action="/admin-desk" className="mt-3 flex flex-wrap items-center gap-2 text-sm">
            {status ? <input type="hidden" name="status" value={status} /> : null}
            <NativeSelect name="shop" defaultValue={shop}>
              <NativeSelectOption value="">Every location</NativeSelectOption>
              {places.map((p) => <NativeSelectOption key={p.code} value={p.code}>{p.name}</NativeSelectOption>)}
            </NativeSelect>
            <NativeSelect name="cat" defaultValue={cat}>
              <NativeSelectOption value="">Every type</NativeSelectOption>
              {categories.map((c) => <NativeSelectOption key={c.value} value={c.value}>{c.label}</NativeSelectOption>)}
            </NativeSelect>
            <Input name="q" defaultValue={search} placeholder="Search item, id, person" className="w-56" />
            <Button type="submit" size="sm" variant="outline">Show</Button>
            {filtered ? <Link href="/admin-desk" className="underline">Clear</Link> : null}
          </form>

          <h2 className="mt-6 text-sm font-medium uppercase tracking-wide text-muted-foreground">Open · {open.total}</h2>
          <p className="mt-1 text-sm text-muted-foreground">Click a request to see all of it{canAct ? ", and to assign, close or reopen it" : ""}.</p>
          <ul className="mt-2 grid gap-3">
            {open.total === 0 ? <li className="text-sm text-muted-foreground">{filtered ? "Nothing open matches." : "Nothing open."}</li> : open.rows.map((r) => (
              <li key={r.id}><RequestCard row={r} canAct={canAct} from="/admin-desk" /></li>
            ))}
          </ul>
          <Pager {...open} href={(n) => pageHref("/admin-desk", { ...keep, closed: q.closed }, n)} />

          <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Closed in the last 60 days · {closed.total}</h2>
          <ul className="mt-2 grid gap-2">
            {closed.total === 0 ? <li className="text-sm text-muted-foreground">{filtered ? "Nothing closed matches." : "Nothing closed yet."}</li> : closed.rows.map((r) => (
              <li key={r.id}><RequestCard row={r} canAct={canAct} from="/admin-desk" /></li>
            ))}
          </ul>
          <Pager {...closed} href={(n) => pageHref("/admin-desk", { ...keep, page: q.page }, n, "closed")} />
        </>
      ) : null}
    </Shell>
  );
}
