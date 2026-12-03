import { FieldSelect } from "@/components/field-select";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { createItem, finishItem } from "@/lib/actions/admin-desk";
import { Shell } from "@/components/shell";
import { KINDS, PLACES, listDesk } from "@/lib/records/admin-desk";
import { requireUser } from "@/lib/session";

export const dynamic = "force-dynamic";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });

export default async function AdminDeskPage({ searchParams }: { searchParams: Promise<{ e?: string; page?: string; closed?: string }> }) {
  const email = await requireUser();
  const q = await searchParams;
  const items = await listDesk();
  const open = slicePage(items.filter((i) => i.status === "open"), readPage(q.page));
  const closed = slicePage(items.filter((i) => i.status !== "open"), readPage(q.closed));

  return (
    <Shell title="Admin and IT" email={email}>
      <p className="text-sm text-muted-foreground">
        Repairs, IT faults, and admin needs from the shops, head office, the warehouse, and e-commerce. Each row has an owner, a due date, and a cost. Saved on this server.
      </p>
      {q.e ? <p className="mt-4 rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 p-4 text-sm">That item was not saved. It needs a place and a description, and a closed item cannot be closed again.</p> : null}
      <form action={createItem} className="mt-4 rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 p-4 grid gap-3 sm:grid-cols-2">
        <FieldSelect name="place" defaultValue={PLACES[0]} options={PLACES.map((p) => ({ value: p, label: p }))} />
        <FieldSelect name="kind" defaultValue={KINDS[0]} options={KINDS.map((k) => ({ value: k, label: k }))} />
        <Input name="what" required placeholder="What is broken or needed" className="sm:col-span-2" />
        <Input name="owner" placeholder="Who is on it" />
        <Input name="due" type="date" />
        <Input name="cost" inputMode="numeric" placeholder="Cost in Rs, optional" />
        <Button className="w-fit" type="submit">Add</Button>
      </form>
      <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Open · {open.total}</h2>
      <ul className="mt-2 grid gap-3">
        {open.total === 0 ? <li className="text-sm text-muted-foreground">Nothing open.</li> : open.rows.map((i) => (
          <li key={i.id} className="rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 p-4 text-sm">
            <p className="font-medium">{i.what}</p>
            <p className="text-muted-foreground mt-1">{i.kind} · {i.place}{i.owner ? ` · ${i.owner}` : ""}{i.due ? ` · due ${i.due}` : ""}{i.cost != null ? ` · Rs ${pkr.format(i.cost)}` : ""}</p>
            <form action={finishItem} className="mt-3 flex flex-wrap gap-2">
              <input type="hidden" name="id" value={i.id} />
              <Input name="cost" inputMode="numeric" placeholder="Final cost" className="w-36" />
              <Button size="sm" name="status" value="done" type="submit">Done</Button>
              <Button size="sm" variant="outline" name="status" value="declined" type="submit">Not approved</Button>
            </form>
          </li>
        ))}
      </ul>
      <Pager {...open} href={(n) => pageHref("/admin-desk", { e: q.e, closed: q.closed }, n)} />
      <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Closed</h2>
      <ul className="mt-2 grid gap-2">
        {closed.rows.map((i) => (
          <li key={i.id} className="rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 px-4 py-3 text-sm">
            {i.what} <span className="text-muted-foreground">· {i.status} · {i.place}{i.cost != null ? ` · Rs ${pkr.format(i.cost)}` : ""}</span>
          </li>
        ))}
      </ul>
      <Pager {...closed} href={(n) => pageHref("/admin-desk", { e: q.e, page: q.page }, n, "closed")} />
    </Shell>
  );
}
