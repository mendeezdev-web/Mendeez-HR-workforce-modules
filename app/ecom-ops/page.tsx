import { BOARD_WAIT_MS, COURIER_HISTORY_FROM, ECOM_OPS_VIEWS, OUTCOMES } from "@/lib/constants";
import type { Board, CourierHistory, DeskLevel, EcomOpsView, OlderParcel, OpsOrder, OpsQuery } from "@/lib/types";
import { Suspense } from "react";
import { BlockLoading } from "@/components/block-loading";
import { FieldSelect } from "@/components/field-select";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { NavMenu } from "@/components/nav-menu";
import { SubmitMenu } from "@/components/submit-menu";
import { Disclosure } from "@/components/disclosure";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { finishIssue, recordIssue, recordOutcome } from "@/lib/actions/ecom-ops";
import { Shell } from "@/components/shell";
import { boardFor, deskLevel, ordersFor } from "@/lib/desk-level";
import { getEcomOps } from "@/lib/live/ecom-ops";
import { shopifyConfigured } from "@/lib/api/shopify";
import { canOpen, shopLock, requireModule } from "@/lib/access";
import { getBoard, getCourierHistory, getOlderCourierParcels } from "@/lib/live/ecom-board";
import { CouriersView, DelayedView, TodayView } from "./board";
import { pktToday } from "@/lib/services/dates";

export const dynamic = "force-dynamic";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });

// a label with its field under it
const FIELD_LABEL = "grid justify-items-start gap-1 leading-normal font-normal";

// The board's first build reads 60 days of Shopify orders and every PostEx parcel, which can take a minute. Past the
// wait the page says so; the build keeps going and the next load shows it.
async function loadBoard(level: DeskLevel): Promise<{ board: Board | null; note: string }> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const board = await Promise.race([getBoard(), new Promise<null>((r) => { timer = setTimeout(() => r(null), BOARD_WAIT_MS); })]);
    return board ? { board: boardFor(board, level), note: "" } : { board: null, note: "The board is still being read from Shopify, PostEx and GTech (the first read after a restart takes a minute or two). Reload this page shortly." };
  } catch {
    return { board: null, note: "Shopify did not answer, so the board could not be built. Try again in a minute." };
  } finally {
    clearTimeout(timer);
  }
}

export default async function EcomOpsPage({ searchParams }: { searchParams: Promise<OpsQuery> }) {
  const email = await requireModule("ecom-ops");
  const q = await searchParams;
  const page = readPage(q.page);
  const view = (ECOM_OPS_VIEWS.some((v) => v[0] === q.view) ? q.view : "today") as EcomOpsView;

  return (
    <Shell title="E-com Ops" email={email} info={<>Orders from checkout to cash. Fulfilling, booking a courier, and cancelling still happen in XStak and Shopify. This desk does not change them. The delivery name and phone are shown only to the people who call the customer; do not copy them elsewhere.</>}>
      
      <div className="mt-3">
        <NavMenu
          label="Desk"
          items={ECOM_OPS_VIEWS.map(([id, label]) => ({
            href: id === "today" ? "/ecom-ops" : `/ecom-ops?view=${id}`,
            label,
            current: view === id,
          }))}
        />
      </div>
      {/* keyed on the desk: the header and the desk menu show at once; the board (up to 25 s cold) streams in */}
      <Suspense key={view} fallback={<BlockLoading label={ECOM_OPS_VIEWS.find((v) => v[0] === view)?.[1] || "the desk"} kind={view === "today" || view === "couriers" ? "tiles" : "table"} />}>
        <OpsBody view={view} q={q} page={page} email={email} />
      </Suspense>
    </Shell>
  );
}

/** The desk's figures: the board for Today and Couriers, the Shopify lists for the rest. */
async function OpsBody({ view, q, page, email }: { view: EcomOpsView; q: OpsQuery; page: number; email: string }) {
  const boardView = view === "today" || view === "couriers" || view === "delayed";
  const level = deskLevel(email);
  const records = level === "team";
  let error = "";
  let data = null as Awaited<ReturnType<typeof getEcomOps>> | null;
  let board: Board | null = null;
  let history: CourierHistory[] = [];
  let olderParcels: OlderParcel[] | null = null;
  // the courier date range: any dates, default 1 Jan 2026 to today
  const today = pktToday();
  const day = (v: string | undefined) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) && v <= today && v >= "2020-01-01" ? v : "");
  let range = { from: day(q.from) || COURIER_HISTORY_FROM, to: day(q.to) || today };
  if (range.from > range.to) range = { from: range.to, to: range.from };
  if (!shopifyConfigured()) error = "Add SHOPIFY_API_KEY to mendeez-live/.env.local, then restart.";
  else if (boardView) {
    // the older-courier totals are a small GTech read; a failure only hides that block
    const [got, older] = await Promise.all([loadBoard(level), view === "couriers" && !q.courier ? getCourierHistory(range.from, range.to).catch(() => []) : Promise.resolve([])]);
    board = got.board;
    history = older;
    error = got.note;
    // a courier with no dispatch in the board's 60 days (blueEX): its parcels come from GTech and the courier's file
    if (board && view === "couriers" && q.courier && !board.couriers.some((c) => c.courier === q.courier)) {
      olderParcels = await getOlderCourierParcels(q.courier, range.from, range.to).catch(() => null);
      if (!olderParcels) error = "GTech or the courier files did not answer, so the parcels could not be listed. Try again in a minute.";
    }
  } else {
    try {
      data = ordersFor(await getEcomOps(), level);
    } catch {
      error = "Shopify did not answer. The key is saved. Try again in a minute.";
    }
  }

  return (
    <>
      {error ? (
        <Card className="mt-4">
          <CardContent>{error}</CardContent>
        </Card>
      ) : null}
      {board && view === "today" ? <TodayView records={records} board={board} card={q.card} clock={q.clock} page={page} /> : null}
      {board && view === "delayed" ? <DelayedView board={board} courier={q.courier} page={page} /> : null}
      {board && view === "couriers" ? <CouriersView imports={level === "team" || level === "finance"} board={board} courier={q.courier} state={q.state} page={page} showMoney={!shopLock(email)} history={history} range={range} older={olderParcels} imported={{ id: q.imported, rows: q.rows, courier: q.co, error: q.err?.slice(0, 300), finance: canOpen(email, "finance") }} /> : null}
      {data && !data.postex ? (
        <Card className="mt-4">
          <CardContent>
            Tracking, failed deliveries, and courier settlement stay blank until POSTEX_API_TOKEN and POSTEX_API_BASE are in mendeez-live/.env.local. They are not filled from an old file.
          </CardContent>
        </Card>
      ) : null}
      {data && view === "confirm" ? <Orders records={records} rows={data.confirm} view="confirm" page={page} note={`${data.confirm.length} cash-on-delivery orders from the last 7 days that are still open and not confirmed.`} /> : null}
      {data && view === "dispatch" ? (
        <>
          <Orders records={records} rows={data.dispatch} view="dispatch" page={page} note={`${data.dispatch.length} still unfulfilled after 24 hours.`} />
          {data.stop.length ? <Orders records={records} rows={data.stop} view="dispatch" page={page} note="Marked cancel or do-not-ship here, and still open in Shopify. Stop them in XStak." /> : null}
        </>
      ) : null}
      {data && view === "returns" ? <Orders records={records} rows={data.refunds} view="returns" page={page} note="Shopify refunds from the last 21 days. A courier return that Shopify has not refunded yet needs PostEx." /> : null}
      {data && view === "cod" ? <Orders records={records} rows={data.cod} view="cod" page={page} note="Fulfilled cash-on-delivery orders still unpaid in Shopify after 5 days. Whether PostEx has settled them waits on the courier token." /> : null}
      {data && view === "issues" ? <Issues records={records} rows={data.issues} page={page} view={view} /> : null}
    </>
  );
}

function Orders({ records, rows, view, note, page }: { records: boolean; rows: OpsOrder[]; view: string; note: string; page: number }) {
  const list = slicePage(rows, page);
  return (
    <>
      <p className="mt-4 text-sm text-muted-foreground">{note}</p>
      <Card className="mt-2 py-0">
        <CardContent className="px-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Order</TableHead>
                <TableHead>Customer · city</TableHead>
                <TableHead>Items</TableHead>
                <TableHead className="text-right">Total</TableHead>
                <TableHead>Desk</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.length === 0 ? (
                <TableRow><TableCell className="text-muted-foreground" colSpan={5}>Nothing in this list.</TableCell></TableRow>
              ) : list.rows.map((o) => (
                <TableRow key={o.name}>
                  <TableCell>{o.name}<span className="block text-neutral-400">{o.at} · {o.ageHours}h · {o.cod ? "COD" : "Prepaid"}</span></TableCell>
                  <TableCell>{o.contact ? <span className="block font-medium">{o.contact}</span> : null}{o.phone ? <a href={`tel:${o.phone}`} className="block text-xs underline">{o.phone}</a> : null}{o.city || "—"}{o.flags.length ? <span className="block text-neutral-400">{o.flags.join(" · ")}</span> : null}</TableCell>
                  <TableCell>{o.items}</TableCell>
                  <TableCell className="text-right">Rs {pkr.format(Math.round(o.total))}</TableCell>
                  <TableCell>
                    {o.outcome ? <span className="block mb-1">{o.outcome.replace("_", " ")}</span> : null}
                    {o.outcomeHist?.length ? (
                      <Disclosure summary={<>{o.outcomeHist.length} earlier</>} className="mb-1 text-muted-foreground" triggerClassName="flex-none justify-start gap-1 py-0 font-normal" contentClassName="pb-0">
                        {o.outcomeHist.map((h) => <span key={h} className="block">{h}</span>)}
                      </Disclosure>
                    ) : null}
                    {view === "returns" || view === "cod" ? o.fulfillment : !records ? null : (
                      <form id={`order-${o.name.replace(/[^a-zA-Z0-9]/g, "")}`} action={recordOutcome}>
                        <input type="hidden" name="order" value={o.name} />
                        <input type="hidden" name="view" value={view} />
                        <input type="hidden" name="back" value={`/ecom-ops?view=${view}`} />
                        <SubmitMenu form={`order-${o.name.replace(/[^a-zA-Z0-9]/g, "")}`} label="Outcome" name="outcome" items={OUTCOMES.map(([id, label]) => ({ value: id, label }))} />
                      </form>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      <Pager {...list} href={(n) => pageHref("/ecom-ops", { view }, n)} />
    </>
  );
}

function Issues({ records, rows, page, view }: { records: boolean; rows: { id: number; order: string; type: string; note: string; at: string }[]; page: number; view: string }) {
  const list = slicePage(rows, page);
  return (
    <>
      <p className="mt-4 text-sm text-muted-foreground">A note for the team. It does not open a courier ticket.</p>
      {records ? <form action={recordIssue} className="mt-3 flex flex-wrap items-end gap-3">
        <Label className={FIELD_LABEL}><span className="block text-muted-foreground">Order</span><Input name="order" className="w-32" /></Label>
        <Label className={FIELD_LABEL}><span className="block text-muted-foreground">Type</span>
          <FieldSelect name="type" defaultValue="late" options={[{ value: "late", label: "Late delivery" }, { value: "wrong", label: "Wrong or missing" }, { value: "quality", label: "Quality" }, { value: "size", label: "Size or exchange" }, { value: "refund", label: "Refund" }, { value: "rider", label: "Rider" }, { value: "other", label: "Other" }]} />
        </Label>
        <Label className={FIELD_LABEL}><span className="block text-muted-foreground">Note</span><Input name="note" className="w-64" /></Label>
        <Button type="submit">Add</Button>
      </form> : null}
      <Card className="mt-3 py-0">
        <CardContent className="px-0">
          <Table>
            <TableHeader><TableRow><TableHead>When</TableHead><TableHead>Order</TableHead><TableHead>Type</TableHead><TableHead>Note</TableHead><TableHead></TableHead></TableRow></TableHeader>
            <TableBody>
              {rows.length === 0 ? <TableRow><TableCell className="text-muted-foreground" colSpan={5}>No open issues.</TableCell></TableRow> : list.rows.map((i) => (
                <TableRow key={i.id}>
                  <TableCell>{i.at}</TableCell>
                  <TableCell>{i.order}</TableCell>
                  <TableCell>{i.type}</TableCell>
                  <TableCell>{i.note}</TableCell>
                  <TableCell>
                    {records ? <form action={finishIssue}><input type="hidden" name="id" value={i.id} /><Button variant="outline" size="sm" type="submit">Close</Button></form> : null}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      <Pager {...list} href={(n) => pageHref("/ecom-ops", { view }, n)} />
    </>
  );
}
