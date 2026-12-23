import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { SubmitMenu } from "@/components/submit-menu";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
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
    <Shell title="Looks" email={email} info={<>A look is a note for what to shoot and post. Saving it here does not change the website.</>}>
      
      {q.e ? (
        <Card className="mt-4">
          <CardContent>
            <p>Add a title before saving.</p>
          </CardContent>
        </Card>
      ) : null}
      <form action={createLook} className="mt-4">
        <Card>
          <CardContent className="grid gap-3">
            <Input name="title" required placeholder="Look name" />
            <Input name="pieces" placeholder="Pieces in the look" />
            <Input name="note" placeholder="What should change" />
            <Button className="w-fit" type="submit">Add look</Button>
          </CardContent>
        </Card>
      </form>
      <ul className="mt-4 grid gap-3">
        {looks.total === 0 ? <li className="text-sm text-muted-foreground">No looks yet.</li> : looks.rows.map((l) => (
          <li key={l.id}>
            <Card>
              <CardContent>
                <p className="font-medium">{l.title}</p>
                <p className="text-muted-foreground mt-1">{l.status}{l.pieces ? ` · ${l.pieces}` : ""}</p>
                {l.note ? <ReadMore text={l.note} lines={2} className="mt-2" /> : null}
                <form id={`look-${l.id}`} action={updateLook} className="mt-3 flex flex-wrap items-center gap-2">
                  <input type="hidden" name="id" value={l.id} />
                  <Input name="note" placeholder="Update the note" className="w-56" />
                  <SubmitMenu form={`look-${l.id}`} label="Status" name="status" items={[{ value: "shot", label: "Shot" }, { value: "posted", label: "Posted" }]} />
                </form>
              </CardContent>
            </Card>
          </li>
        ))}
      </ul>
      <Pager {...looks} href={(n) => pageHref("/creative/looks", { e: q.e }, n)} />
    </Shell>
  );
}
