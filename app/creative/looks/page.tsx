import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { SubmitMenu } from "@/components/submit-menu";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { createLook, updateLook } from "@/lib/actions/looks";
import { Shell } from "@/components/shell";
import { ReadMore } from "@/components/read-more";
import { listLooks } from "@/lib/records/looks";
import { requireModule } from "@/lib/access";

export const dynamic = "force-dynamic";

export default async function LooksPage({ searchParams }: { searchParams: Promise<{ e?: string; page?: string }> }) {
  const email = await requireModule("creative");
  const q = await searchParams;
  const looks = slicePage(await listLooks(), readPage(q.page));

  return (
    <Shell title="Looks" email={email}>
      <p className="text-sm text-muted-foreground">
        A look is a note for what to shoot and post. Saving it here does not change the website.
      </p>
      {q.e ? <p className="mt-4 rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 p-4 text-sm">Add a title before saving.</p> : null}
      <form action={createLook} className="mt-4 rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 p-4 grid gap-3">
        <Input name="title" required placeholder="Look name" />
        <Input name="pieces" placeholder="Pieces in the look" />
        <Input name="note" placeholder="What should change" />
        <Button className="w-fit" type="submit">Add look</Button>
      </form>
      <ul className="mt-4 grid gap-3">
        {looks.total === 0 ? <li className="text-sm text-muted-foreground">No looks yet.</li> : looks.rows.map((l) => (
          <li key={l.id} className="rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 p-4 text-sm">
            <p className="font-medium">{l.title}</p>
            <p className="text-muted-foreground mt-1">{l.status}{l.pieces ? ` · ${l.pieces}` : ""}</p>
            {l.note ? <ReadMore text={l.note} lines={2} className="mt-2" /> : null}
            <form id={`look-${l.id}`} action={updateLook} className="mt-3 flex flex-wrap items-center gap-2">
              <input type="hidden" name="id" value={l.id} />
              <Input name="note" placeholder="Update the note" className="w-56" />
              <SubmitMenu form={`look-${l.id}`} label="Status" name="status" items={[{ value: "shot", label: "Shot" }, { value: "posted", label: "Posted" }]} />
            </form>
          </li>
        ))}
      </ul>
      <Pager {...looks} href={(n) => pageHref("/creative/looks", { e: q.e }, n)} />
    </Shell>
  );
}
