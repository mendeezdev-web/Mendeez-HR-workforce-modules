import { DRAFTS_TAKEN_NOTE, TEMPLATE_COLUMNS, TEMPLATE_EXAMPLE, UPLOADER_STATUS_TONE, VERDICT_TONE } from "@/lib/constants";
import Link from "next/link";
import { Shell } from "@/components/shell";
import { SheetField } from "@/components/sheet-field";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { checkSheetAction, createDraftsAction, publishBatchAction, rejectBatchAction, teachCheckerAction } from "@/lib/actions/uploader";
import { ShopifyChanges } from "@/components/shopify-changes";
import { getBatch, listBatches } from "@/lib/live/product-uploader";
import { readAppConfig } from "@/lib/live/app-config";
import { UPLOAD_REJECTIONS_KEY, rejectionOf, rejectionsDoc, shownStatus } from "@/lib/upload-rejections";
import { CHECKER_MODEL } from "@/lib/live/claude-check";
import { canPublish } from "@/lib/live/shopify-publish";
import { requireModule } from "@/lib/access";

export const dynamic = "force-dynamic";
// a batch is written product by product, each with a read before and after
export const maxDuration = 300;

export default async function UploaderPage({ searchParams }: { searchParams: Promise<{ batch?: string; error?: string; done?: string; taught?: string; rejected?: string; undone?: string }> }) {
  const email = await requireModule("ecom-ops");
  const q = await searchParams;
  const batchId = Number(q.batch);
  const batch = batchId ? await getBatch(batchId) : null;
  const recent = await listBatches();
  const rejections = rejectionsDoc(await readAppConfig(UPLOAD_REJECTIONS_KEY).catch(() => null));
  const rejection = batch ? rejectionOf(rejections, batch.id) : null;
  const ready = batch ? batch.products.filter((p) => p.status === "ready").length : 0;
  const drafts = batch ? batch.products.filter((p) => p.status === "draft").length : 0;
  const approver = canPublish(email);
  const template = [TEMPLATE_COLUMNS.join(","), TEMPLATE_EXAMPLE.join(",")].join("\n");

  return (
    <Shell title="Product uploader" email={email} info={<>Paste or upload Sufyan&apos;s sheet (CSV) to check it. The check writes nothing to Shopify. Creating drafts makes DRAFT products only, for the rows that pass. Publishing to the website is Ata&apos;s step: each draft needs a picture, central stock in GTech and alt text.</>}>
      
      {q.taught ? (
        <Card className="mt-4 text-emerald-700">
          <CardContent>The lesson is saved. The next sheet is checked with it.</CardContent>
        </Card>
      ) : null}
      {q.rejected ? (
        <Card className="mt-4 text-emerald-700">
          <CardContent>The batch is rejected. Nothing can be created or published from it.</CardContent>
        </Card>
      ) : null}
      {q.error ? (
        <Card className="mt-4 text-red-700">
          <CardContent>{q.error}</CardContent>
        </Card>
      ) : null}
      {q.done ? (
        <Card className="mt-4 text-emerald-700">
          <CardContent>Published {q.done} product{q.done === "1" ? "" : "s"} to the website.</CardContent>
        </Card>
      ) : null}

      <form action={checkSheetAction} className="mt-4">
        <Card>
          <CardContent className="grid gap-3">
            <Label htmlFor="label">Batch name (optional)</Label>
            <Input id="label" name="label" className="h-9 bg-background px-3" placeholder="e.g. Winter trunks, 28 Nov" />
            <SheetField defaultValue={template} />
            <div>
              <Button type="submit" className="h-9 px-4">Check sheet</Button>
            </div>
          </CardContent>
        </Card>
      </form>

      {recent.length ? (
        <>
          <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Recent batches</h2>
          <ul className="mt-2 grid gap-2 text-sm">
            {recent.map((b) => (
              <li key={b.id}>
                <Link className="underline underline-offset-4" href={`/ecom-ops/uploader?batch=${b.id}`}>
                  #{b.id} {b.label || "(no name)"}
                </Link>{" "}
                <span className="text-muted-foreground">· {b.at} · {b.by} · {shownStatus(b.status, !!rejectionOf(rejections, b.id))}</span>
              </li>
            ))}
          </ul>
        </>
      ) : null}

      {batch ? (
        <>
          <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Batch #{batch.id} {batch.label}</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Checked {batch.at} by {batch.by}. GTech stock as of {batch.stock_at || "unknown"}. {ready} ready, {batch.products.length - ready} blocked. Status: {shownStatus(batch.status, !!rejection)}.
            {batch.drafted_at ? ` Drafts made ${batch.drafted_at} by ${batch.drafted_by}.` : ""}
            {batch.approval ? ` Last publish step ${batch.approval.at} by ${batch.approval.by}.` : ""}
          </p>

          {rejection ? (
            <Card className="mt-4 text-red-700">
              <CardContent>Rejected {rejection.at} by {rejection.by}: {rejection.reason}. Drafts already made in Shopify stay as drafts and are never published from here.</CardContent>
            </Card>
          ) : null}

          {rejection ? null : batch.status === "checked" && batch.drafted_at ? (
            <p className="mt-4 text-sm text-muted-foreground">{DRAFTS_TAKEN_NOTE}</p>
          ) : batch.status === "checked" && ready > 0 ? (
            <form action={createDraftsAction} className="mt-4">
              <Card>
                <CardContent className="grid gap-3">
                  <input type="hidden" name="batch" value={batch.id} />
                  <Label className="items-start leading-normal font-normal">
                    <Checkbox name="confirm" value="yes" className="mt-0.5" />
                    <span>Create {ready} DRAFT product{ready === 1 ? "" : "s"} in Shopify now. They stay drafts until Ata publishes them below. Blocked rows are not created.</span>
                  </Label>
                  <div>
                    <Button type="submit" className="h-9 px-4">Create drafts</Button>
                  </div>
                </CardContent>
              </Card>
            </form>
          ) : null}

          {!rejection && batch.status === "drafts" && drafts > 0 ? (
            approver ? (
              <form action={publishBatchAction} className="mt-4">
                <Card>
                  <CardContent className="grid gap-3">
                    <input type="hidden" name="batch" value={batch.id} />
                    <p className="text-sm">{drafts} draft{drafts === 1 ? "" : "s"} waiting. Each goes live only if it has a picture, central stock in GTech and alt text. The rest stay as drafts with a note.</p>
                    <Label className="items-start leading-normal font-normal">
                      <Checkbox name="confirm" value="yes" className="mt-0.5" />
                      <span>Make the ready drafts ACTIVE and publish them on the Online Store now.</span>
                    </Label>
                    <div>
                      <Button type="submit" className="h-9 px-4">Publish to website</Button>
                    </div>
                  </CardContent>
                </Card>
              </form>
            ) : (
              <p className="mt-4 text-sm text-muted-foreground">{drafts} draft{drafts === 1 ? "" : "s"} waiting for Ata to publish.</p>
            )
          ) : null}

          {approver && !rejection && batch.status !== "live" ? (
            <form action={rejectBatchAction} className="mt-4">
              <Card>
                <CardContent className="grid gap-2">
                  <input type="hidden" name="batch" value={batch.id} />
                  <Label className="grid justify-items-stretch gap-1 leading-normal font-normal">Reject this batch. Say what is wrong; nothing can be created or published from it afterwards.
                    <Input name="reason" maxLength={400} className="bg-background px-2" />
                  </Label>
                  <Label className="leading-normal font-normal"><Checkbox name="teach" value="yes" />Also teach the checker this as a rule</Label>
                  <div><Button type="submit" variant="outline">Reject the batch</Button></div>
                </CardContent>
              </Card>
            </form>
          ) : null}

          {approver ? (
            <form action={teachCheckerAction} className="mt-4">
              <Card>
                <CardContent className="grid gap-2">
                  <input type="hidden" name="batch" value={batch.id} />
                  <Label className="grid justify-items-stretch gap-1 leading-normal font-normal">Something the checker should have caught? Write it as one rule; every later sheet is checked with it.
                    <Input name="lesson" maxLength={300} className="bg-background px-2" />
                  </Label>
                  <div><Button type="submit" variant="outline">Teach the checker</Button></div>
                </CardContent>
              </Card>
            </form>
          ) : null}

          <Card className="mt-4 py-0">
            <CardContent className="px-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Title</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead className="text-right">Price</TableHead>
                    <TableHead className="text-right">Sizes</TableHead>
                    <TableHead className="text-right">On hand</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead title={`The AI check of each row is done by Google Gemini (${CHECKER_MODEL}).`}>Checker (Gemini)</TableHead>
                    <TableHead>Notes</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {batch.products.map((p) => (
                    <TableRow key={p.key}>
                      <TableCell>
                        {p.title}
                        {p.handle ? <div className="text-xs text-muted-foreground">/{p.handle}</div> : null}
                      </TableCell>
                      <TableCell>{p.product_type || "—"}</TableCell>
                      <TableCell className="text-right">
                        {p.price ? `Rs ${p.price}` : "—"}
                        {p.compare_at ? <div className="text-xs text-muted-foreground">was {p.compare_at}</div> : null}
                      </TableCell>
                      <TableCell className="text-right">{p.sizes.map((s) => s.size).join(", ") || "—"}</TableCell>
                      <TableCell className="text-right">{p.on_hand}</TableCell>
                      <TableCell className={UPLOADER_STATUS_TONE[p.status]}>{p.status}</TableCell>
                      <TableCell className="max-w-xs text-xs">
                        {p.ai ? (
                          <>
                            <div className={VERDICT_TONE[p.ai.verdict] || ""}>{p.ai.verdict}</div>
                            {p.ai.reasons.map((r) => <div key={"r" + r} className="text-muted-foreground">{r}</div>)}
                            {p.ai.fix ? <div className="text-amber-700">Fix: {p.ai.fix}</div> : null}
                            {p.ai.description ? <div className="mt-1 text-muted-foreground">Draft text: {p.ai.description}</div> : null}
                          </>
                        ) : (
                          <span className="text-muted-foreground">not checked</span>
                        )}
                      </TableCell>
                      <TableCell className="text-xs">
                        {p.rules.block.map((m) => <div key={"b" + m} className="text-red-700">Blocked: {m}</div>)}
                        {p.rules.approve.map((m) => <div key={"a" + m} className="text-amber-700">Needs Ata: {m}</div>)}
                        {p.rules.warn.map((m) => <div key={"w" + m} className="text-muted-foreground">Warning: {m}</div>)}
                        {p.error ? <div className="text-red-700">Shopify: {p.error}</div> : null}
                        {p.note ? <div className="text-amber-700">{p.note}</div> : null}
                        {!p.rules.block.length && !p.rules.approve.length && !p.rules.warn.length && !p.error && !p.note ? <span className="text-muted-foreground">OK</span> : null}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
          <ShopifyChanges email={email} batch={batch.id} back={`/ecom-ops/uploader?batch=${batch.id}`} undone={q.undone} />
        </>
      ) : null}
    </Shell>
  );
}
