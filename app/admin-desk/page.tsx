import { FieldSelect } from "@/components/field-select";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { OwnerRequestForm, RequestMessage } from "@/components/request-forms";
import { Shell } from "@/components/shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { createDeskRequest } from "@/lib/actions/admin-desk";
import { deskAccess } from "@/lib/live/admin-desk";
import { REQUEST_CATEGORIES, getRetailRequests, type RequestRow } from "@/lib/live/retail-requests";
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

// The Admin and IT desk reads the same request book as Retail > Shop requests (app_shop_requests, plus the open
// maintenance findings from the daily walk), as the legacy desk did. Shops raise theirs from My Outlet > Requests.
export default async function AdminDeskPage({ searchParams }: { searchParams: Promise<{ e?: string; saved?: string; sent?: string; page?: string; closed?: string }> }) {
  const email = await requireModule("admin-desk");
  const q = await searchParams;
  const access = await deskAccess(email);
  const [book, mine] = await Promise.all([
    getRetailRequests(false, access.codes),
    access.ownOnly ? listShopRequestDocs().then((docs) => new Set(docs.filter((d) => String(d.created_by || "").toLowerCase() === email.toLowerCase()).map((d) => d.id))) : Promise.resolve(null),
  ]);
  const rows = mine ? book.rows.filter((r) => mine.has(r.id)) : book.rows;
  const open = slicePage(rows.filter((r) => OPEN.includes(r.status)), readPage(q.page));
  const closed = slicePage(rows.filter((r) => !OPEN.includes(r.status)), readPage(q.closed));
  const categories = Object.entries(REQUEST_CATEGORIES).map(([id, [label]]) => ({ value: id, label }));

  return (
    <Shell title="Admin and IT" email={email}>
      <p className="text-sm text-muted-foreground">
        Repairs, IT faults, and admin needs from the shops, head office, the warehouse, and e-commerce, with the daily walk&apos;s open maintenance findings beside them. One list: who is on it, by when, and what was spent.
        {mine ? " You see the requests you raised." : ""}
      </p>
      <RequestMessage flag={q.sent ? "sent" : q.saved ? "saved" : q.e} />

      {mine ? null : (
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
      )}

      {access.owner ? (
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
          <Input name="item" required minLength={3} maxLength={120} placeholder="What is broken or needed" className="sm:col-span-2" />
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
        </form>
      ) : null}

      <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Open · {open.total}</h2>
      <ul className="mt-2 grid gap-3">
        {open.total === 0 ? <li className="text-sm text-muted-foreground">Nothing open.</li> : open.rows.map((r) => (
          <li key={r.id} className={`${CARD} p-4 text-sm`}>
            <p className="font-medium">{r.item}</p>
            {r.description ? <p className="mt-1">{r.description}</p> : null}
            <p className="text-muted-foreground mt-1">
              {r.id} · {r.categoryLabel} · {r.shop}{r.qty != null ? ` · qty ${pkr.format(r.qty)}` : ""} · {r.priority} · opened {r.opened}{r.raisedBy ? ` by ${r.raisedBy}` : ""}
            </p>
            <p className={`mt-1 ${tone(r)}`}>
              {r.statusLabel}{r.assignee ? ` · ${r.assignee}` : ""}{r.due ? ` · due ${r.due}` : ""}{r.overdue ? " · overdue" : ""}{r.backlog ? " · backlog" : ""}{r.looksFixed ? " · looks fixed on the walk" : ""}{money(r.estimate)}
            </p>
          </li>
        ))}
      </ul>
      <Pager {...open} href={(n) => pageHref("/admin-desk", { closed: q.closed }, n)} />

      <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Closed in the last 60 days · {closed.total}</h2>
      <ul className="mt-2 grid gap-2">
        {closed.total === 0 ? <li className="text-sm text-muted-foreground">Nothing closed yet.</li> : closed.rows.map((r) => (
          <li key={r.id} className={`${CARD} px-4 py-3 text-sm`}>
            {r.item} <span className="text-muted-foreground">· {r.id} · {r.statusLabel} · {r.shop}{r.closed ? ` · ${r.closed}` : ""}{money(r.cost)}{r.reject ? ` · ${r.reject}` : ""}</span>
          </li>
        ))}
      </ul>
      <Pager {...closed} href={(n) => pageHref("/admin-desk", { page: q.page }, n, "closed")} />
    </Shell>
  );
}
