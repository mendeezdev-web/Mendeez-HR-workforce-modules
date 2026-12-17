import { FormBusy } from "@/components/form-busy";
import { CARD, DRAFTS_TAKEN_NOTE, TEMPLATE_COLUMNS, TEMPLATE_EXAMPLE, UPLOADER_STATUS_TONE, VERDICT_TONE } from "@/lib/constants";
import Link from "next/link";
import { Shell } from "@/components/shell";
import { SheetField } from "@/components/sheet-field";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { checkSheetAction, createDraftsAction, publishBatchAction, rejectBatchAction, teachCheckerAction } from "@/lib/actions/uploader";
import { getBatch, listBatches } from "@/lib/live/product-uploader";
import { readAppConfig } from "@/lib/live/app-config";
import { UPLOAD_REJECTIONS_KEY, rejectionOf, rejectionsDoc, shownStatus } from "@/lib/upload-rejections";
import { CHECKER_MODEL } from "@/lib/live/claude-check";
import { canPublish } from "@/lib/live/shopify-publish";
import { requireModule } from "@/lib/access";

export const dynamic = "force-dynamic";

export default async function UploaderPage({ searchParams }: { searchParams: Promise<{ batch?: string; error?: string; done?: string; taught?: string; rejected?: string }> }) {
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
      
      {q.taught ? <p className="mt-4 rounded-xl bg-card p-4 text-sm text-emerald-700 ring-1 ring-foreground/10">The lesson is saved. The next sheet is checked with it.</p> : null}
      {q.rejected ? <p className="mt-4 rounded-xl bg-card p-4 text-sm text-emerald-700 ring-1 ring-foreground/10">The batch is rejected. Nothing can be created or published from it.</p> : null}
      {q.error ? <p className="mt-4 rounded-xl bg-card p-4 text-sm text-red-700 ring-1 ring-foreground/10">{q.error}</p> : null}
      {q.done ? <p className="mt-4 rounded-xl bg-card p-4 text-sm text-emerald-700 ring-1 ring-foreground/10">Published {q.done} product{q.done === "1" ? "" : "s"} to the website.</p> : null}

      <form action={checkSheetAction} className={`mt-4 grid gap-3 ${CARD}`}>
        <label className="text-sm font-medium" htmlFor="label">Batch name (optional)</label>
        <input id="label" name="label" className="rounded-md border bg-background px-3 py-2 text-sm" placeholder="e.g. Winter trunks, 28 Nov" />
        <SheetField defaultValue={template} />
        <div>
          <button type="submit" className="rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground">Check sheet<FormBusy /></button>
        </div>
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
            <p className="mt-4 rounded-xl bg-card p-4 text-sm text-red-700 ring-1 ring-foreground/10">Rejected {rejection.at} by {rejection.by}: {rejection.reason}. Drafts already made in Shopify stay as drafts and are never published from here.</p>
          ) : null}

          {rejection ? null : batch.status === "checked" && batch.drafted_at ? (
            <p className="mt-4 text-sm text-muted-foreground">{DRAFTS_TAKEN_NOTE}</p>
          ) : batch.status === "checked" && ready > 0 ? (
            <form action={createDraftsAction} className={`mt-4 grid gap-3 ${CARD}`}>
              <input type="hidden" name="batch" value={batch.id} />
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" name="confirm" value="yes" className="mt-1" />
                <span>Create {ready} DRAFT product{ready === 1 ? "" : "s"} in Shopify now. They stay drafts until Ata publishes them below. Blocked rows are not created.</span>
              </label>
              <div>
                <button type="submit" className="rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground">Create drafts<FormBusy /></button>
              </div>
            </form>
          ) : null}

          {!rejection && batch.status === "drafts" && drafts > 0 ? (
            approver ? (
              <form action={publishBatchAction} className={`mt-4 grid gap-3 ${CARD}`}>
                <input type="hidden" name="batch" value={batch.id} />
                <p className="text-sm">{drafts} draft{drafts === 1 ? "" : "s"} waiting. Each goes live only if it has a picture, central stock in GTech and alt text. The rest stay as drafts with a note.</p>
                <label className="flex items-start gap-2 text-sm">
                  <input type="checkbox" name="confirm" value="yes" className="mt-1" />
                  <span>Make the ready drafts ACTIVE and publish them on the Online Store now.</span>
                </label>
                <div>
                  <button type="submit" className="rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground">Publish to website<FormBusy /></button>
                </div>
              </form>
            ) : (
              <p className="mt-4 text-sm text-muted-foreground">{drafts} draft{drafts === 1 ? "" : "s"} waiting for Ata to publish.</p>
            )
          ) : null}

          {approver && !rejection && batch.status !== "live" ? (
            <form action={rejectBatchAction} className={`mt-4 grid gap-2 ${CARD}`}>
              <input type="hidden" name="batch" value={batch.id} />
              <label className="text-sm">Reject this batch. Say what is wrong; nothing can be created or published from it afterwards.
                <input name="reason" maxLength={400} className="mt-1 w-full rounded-md border bg-background px-2 py-1" />
              </label>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="teach" value="yes" />Also teach the checker this as a rule</label>
              <div><button type="submit" className="rounded-md border px-3 py-1 text-sm">Reject the batch<FormBusy /></button></div>
            </form>
          ) : null}

          {approver ? (
            <form action={teachCheckerAction} className={`mt-4 grid gap-2 ${CARD}`}>
              <input type="hidden" name="batch" value={batch.id} />
              <label className="text-sm">Something the checker should have caught? Write it as one rule; every later sheet is checked with it.
                <input name="lesson" maxLength={300} className="mt-1 w-full rounded-md border bg-background px-2 py-1" />
              </label>
              <div><button type="submit" className="rounded-md border px-3 py-1 text-sm">Teach the checker<FormBusy /></button></div>
            </form>
          ) : null}

          <div className="mt-4 overflow-x-auto rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10">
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
          </div>
        </>
      ) : null}
    </Shell>
  );
}
