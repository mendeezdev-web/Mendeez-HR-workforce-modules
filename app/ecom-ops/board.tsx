import { Info } from "@/components/info";
import { CFG, COURIER_STATES, DELAY_DAYS_KARACHI, DELAY_DAYS_OTHER, OLDER_COURIER_STATES, OUTCOMES, OUTCOME_CARDS } from "@/lib/constants";
import type { Board, BoardRow, CardOut, CourierHistory, CourierShip, OlderParcel } from "@/lib/types";
import Link from "next/link";
import { Pager, pageHref, slicePage } from "@/components/pager";
import { SubmitMenu } from "@/components/submit-menu";
import { Disclosure } from "@/components/disclosure";
import { LinkTabs } from "@/components/link-tabs";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { recordOutcome } from "@/lib/actions/ecom-ops";
import { importCourierFileAction } from "@/lib/actions/courier";
import { CourierFileUpload } from "@/components/courier-file-upload";
import { cardRows, courierRows, delayedRows, olderRows } from "@/lib/live/ecom-board";
import { delayLimit, isDelayed } from "@/lib/courier-delay";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });
const rs = (n: number | null | undefined) => (n == null ? "—" : "Rs " + pkr.format(Math.round(n)));
const n0 = (n: number) => pkr.format(n);

// the parcel filters are many and long, so the tab row and each label may wrap onto more lines
const WRAP_TABS = "mt-2 *:data-[slot=tabs-list]:h-auto **:data-[slot=tabs-trigger]:h-auto **:data-[slot=tabs-trigger]:min-h-7 **:data-[slot=tabs-trigger]:whitespace-normal **:data-[slot=tabs-trigger]:max-w-full";
const DATE_LABEL = "grid justify-items-start gap-1 text-xs leading-normal font-normal text-muted-foreground";
const DATE_INPUT = "h-9 w-auto bg-card text-foreground";

function dur(h: number) {
  const a = Math.abs(h);
  return a < 1 ? `${Math.max(1, Math.round(a * 60))} min` : a < 48 ? `${Math.round(a)} h` : `${Math.round(a / 24)} days`;
}

function Tile({ href, label, value, sub, tone }: { href: string; label: string; value: string; sub?: string; tone?: "bad" | "warn" | "good" | "plain" }) {
  const color = tone === "bad" ? "text-red-700" : tone === "warn" ? "text-amber-600" : tone === "good" ? "text-emerald-700" : "";
  return (
    <Link href={href} className="block rounded-xl">
      <Card className="h-full overflow-visible transition hover:ring-foreground/30">
        <CardContent>
          <p className="text-xs text-muted-foreground">{label}</p>
          <p className={`mt-1 text-2xl font-semibold tabular-nums ${color}`}>{value}</p>
          {sub ? <p className="mt-1 text-xs text-muted-foreground">{sub}</p> : null}
        </CardContent>
      </Card>
    </Link>
  );
}

function Sources({ board }: { board: Board }) {
  const p = board.progress;
  return (
    <p className="mt-3 text-xs text-muted-foreground">
      Built {board.built} PKT from {board.window.board} ({n0(board.ordersInWindow)} orders). Shopify {board.sources.shopify}. PostEx {board.sources.postex}. GTech {board.sources.gtech}.{board.sources.xstak ? ` XStak ${board.sources.xstak}.` : ""} Stock: {board.sources.stock}.
      {p ? ` PostEx step history read for ${n0(p.histRead)} of ${n0(p.histWanted)} parcels on the road; payment state read for ${n0(p.payRead)} of ${n0(p.payWanted)} delivered parcels${p.running ? " (still reading, numbers fill in on the next refresh)" : ""}. A parcel not read yet is left out of the rescue, hub, out-today and not-paid cards, never guessed.` : ""}
    </p>
  );
}

export function TodayView({ records, board, card, clock, page }: { records: boolean; board: Board; card?: string; clock?: string; page: number }) {
  if (card) return <CardList records={records} board={board} card={card} clock={clock} page={page} />;
  const late = board.cards.filter((c) => c.late).sort((a, b) => b.late - a.late);
  const soon = board.cards.filter((c) => c.soon).sort((a, b) => b.soon - a.soon);
  const href = (k: string, cl?: string) => `/ecom-ops?card=${k}${cl ? `&clock=${cl}` : ""}`;
  return (
    <>
      {!board.sources.postexLive ? (
        <Card className="mt-4 text-red-700">
          <CardContent>
            PostEx is {board.sources.postex}. Orders already with PostEx are left out of every card until PostEx answers, so the counts below are only the orders not yet dispatched and other couriers. Nothing is guessed from an old file.
          </CardContent>
        </Card>
      ) : null}
      <section className="mt-4">
        <Card className={late.length ? "ring-red-300" : "ring-emerald-300"}>
          <CardContent className="text-base">
            <h2 className="font-semibold">Do this now</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Every step has a clock: confirm within {CFG.confirm_hours} h, book with PostEx within {CFG.book_hours} h, call a failed delivery within {CFG.rescue_call_hours} h, returns back with us within {CFG.return_back_days} days and posted in GTech within {CFG.return_post_hours} h. Late first. Open a card to see every order behind it.
            </p>
            {!late.length && !soon.length ? <p className="mt-3 font-semibold text-emerald-700">Everything is on time.</p> : (
              <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
                {late.map((c) => <Tile key={`l-${c.key}`} href={href(c.key, "late")} label={`LATE · ${c.title}`} value={n0(c.late)} sub={c.owner} tone="bad" />)}
                {soon.map((c) => <Tile key={`s-${c.key}`} href={href(c.key, "soon")} label={`Due in the next 4 h · ${c.title}`} value={n0(c.soon)} sub={c.owner} tone="warn" />)}
              </div>
            )}
          </CardContent>
        </Card>
      </section>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
        <Tile
          href={href("dispatch_lag")}
          label="Dispatched within 24 h"
          value={board.kpi.within24Pct == null ? "—" : `${board.kpi.within24Pct}%`}
          sub={board.kpi.p50h == null ? "No dispatches in the window" : `half of orders leave within ${board.kpi.p50h} h · ${n0(board.kpi.late.length)} took longer`}
          tone="plain"
        />
        {board.cards.map((c: CardOut) => (
          <Tile key={c.key} href={href(c.key)} label={c.title} value={n0(c.n)} sub={c.late ? `${n0(c.late)} late · ${c.owner}` : c.owner} tone={c.n ? "bad" : "good"} />
        ))}
      </div>
      <Sources board={board} />
    </>
  );
}

function CardList({ records, board, card, clock, page }: { records: boolean; board: Board; card: string; clock?: string; page: number }) {
  const cl = clock === "late" || clock === "soon" ? clock : undefined;
  const got = cardRows(board, card, cl);
  if (!got) return (
    <Card className="mt-4">
      <CardContent>That card does not exist. <Link href="/ecom-ops" className="underline">Back to the board</Link></CardContent>
    </Card>
  );
  const list = slicePage(got.rows, page);
  const keep = { card, clock: cl };
  const backHref = pageHref("/ecom-ops", keep, page);
  const chip = (label: string, value?: string) => ({ href: `/ecom-ops?card=${card}${value ? `&clock=${value}` : ""}`, label, current: (value ?? "") === (cl ?? "") });
  const timed = got.rows.some((r) => r.clock) || cl;
  const withOutcome = OUTCOME_CARDS.has(card);
  return (
    <>
      <p className="mt-4 text-sm"><Link href="/ecom-ops" className="underline">← All cards</Link></p>
      <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="text-lg font-semibold">{got.title}</h2>
        <span className="text-2xl font-semibold tabular-nums">{n0(got.rows.length)}</span>
        <span className="text-sm text-muted-foreground">Owner: {got.owner}</span>
        <Downloads href={`/ecom-ops/export?card=${card}${cl ? `&clock=${cl}` : ""}`} />
      </div>
      <p className="mt-1 text-sm text-muted-foreground">{got.help}</p>
      {timed && card !== "dispatch_lag" ? <LinkTabs label="Clock" className={WRAP_TABS} items={[chip("All"), chip("Late", "late"), chip("Due in 4 h", "soon")]} /> : null}
      <Card className="mt-3 py-0">
        <CardContent className="px-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Order</TableHead>
                <TableHead>Customer · city</TableHead>
                <TableHead>Items</TableHead>
                <TableHead>Courier · CN</TableHead>
                <TableHead>Where it is</TableHead>
                <TableHead className="text-right">Amount</TableHead>
                <TableHead>{card === "dispatch_lag" ? "Dispatch took" : "Clock"}</TableHead>
                <TableHead>{withOutcome ? "Desk" : "Owner"}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.rows.length === 0 ? (
                <TableRow><TableCell colSpan={8} className="text-muted-foreground">Nothing in this list.</TableCell></TableRow>
              ) : list.rows.map((r) => <Row key={`${r.n}-${r.cn}`} records={records} r={r} card={card} back={backHref} withOutcome={withOutcome} />)}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      <Pager {...list} href={(n) => pageHref("/ecom-ops", keep, n)} />
      <Sources board={board} />
    </>
  );
}

function Row({ records, r, card, back, withOutcome }: { records: boolean; r: BoardRow; card: string; back: string; withOutcome: boolean }) {
  const formId = `o-${card}-${r.n.replace(/[^a-zA-Z0-9]/g, "")}`;
  const c = r.clock;
  return (
    <TableRow className="align-top">
      <TableCell className="whitespace-nowrap">
        <span className="font-medium">{r.n}</span>
        <span className="block text-xs text-muted-foreground">{r.placed} · {r.age_h} h ago</span>
        <span className="block text-xs text-muted-foreground">{r.pay} · {r.fin}</span>
      </TableCell>
      <TableCell>
        {r.contact ? <span className="block font-medium">{r.contact}</span> : null}
        {r.phone ? <a href={`tel:${r.phone}`} className="block text-xs underline">{r.phone}</a> : null}
        {r.customer || (r.contact ? null : "—")}
        <span className="block text-xs text-muted-foreground">{r.city || "no city"}</span>
        {r.flags.length ? <span className="block text-xs text-amber-700">{r.flags.join(" · ")}</span> : null}
      </TableCell>
      <TableCell className="max-w-72 text-xs">
        {r.items}
        {r.noStock.length ? <span className="block text-red-700">No stock: {r.noStock.join(", ")}</span> : null}
      </TableCell>
      <TableCell className="whitespace-nowrap text-xs">
        {r.courier || "—"}
        {r.cn ? <span className="block">CN {r.cn}</span> : null}
        {r.booked ? <span className="block text-muted-foreground">booked {r.booked}{r.daysOnRoad != null ? ` · ${r.daysOnRoad} d` : ""}</span> : null}
      </TableCell>
      <TableCell className="max-w-80 text-xs">
        <span className="font-medium">{r.stage}</span>{r.courierStatus ? ` · ${r.courierStatus}` : ""}
        {r.attempt ? <span className="block text-red-700">Failed attempt {r.attempt}</span> : null}
        {r.lastStep ? <span className="block text-muted-foreground">Last step {r.lastStep}</span> : null}
        {r.gtech ? <span className="block text-muted-foreground">GTech {r.gtech}{r.gtechReturn ? ` · return ${r.gtechReturn}` : " · no return posted"}</span> : null}
        {r.paid ? <span className="block">PostEx payment: {r.paid}</span> : null}
      </TableCell>
      <TableCell className="whitespace-nowrap text-right tabular-nums">
        {rs(r.tot)}
        {r.cod != null && r.cod !== r.tot ? <span className="block text-xs text-muted-foreground">COD {rs(r.cod)}</span> : null}
      </TableCell>
      <TableCell className="whitespace-nowrap text-xs">
        {card === "dispatch_lag" ? `${r.dispatchLagH ?? "—"} h` : c ? (
          <span className={c.left_h < 0 ? "text-red-700" : c.left_h <= 4 ? "text-amber-600" : "text-emerald-700"}>
            {c.step}: {c.left_h < 0 ? `LATE by ${dur(c.left_h)}` : `${dur(c.left_h)} left`}
            <span className="block text-muted-foreground">due {c.due}</span>
          </span>
        ) : "—"}
      </TableCell>
      <TableCell className="text-xs">
        {withOutcome ? (
          <>
            {r.outcome ? <span className="mb-1 block">{r.outcome.replace("_", " ")}</span> : null}
            {r.outcomeHist?.length ? (
              <Disclosure summary={<>{r.outcomeHist.length} earlier</>} className="mb-1 text-muted-foreground" triggerClassName="flex-none justify-start gap-1 py-0 text-xs font-normal" contentClassName="pb-0 text-xs">
                {r.outcomeHist.map((h) => <span key={h} className="block">{h}</span>)}
              </Disclosure>
            ) : null}
            {records ? <form id={formId} action={recordOutcome}>
              <input type="hidden" name="order" value={r.n} />
              <input type="hidden" name="back" value={back} />
              <SubmitMenu form={formId} label="Outcome" name="outcome" items={OUTCOMES.map(([value, label]) => ({ value, label }))} />
            </form> : null}
          </>
        ) : r.owner}
      </TableCell>
    </TableRow>
  );
}

export type ImportNote = { id?: string; rows?: string; courier?: string; error?: string; finance: boolean };

/** Import a courier's own status file (Excel or CSV): saved as a proposed run, which finance accepts on Finance > Courier. */
function ImportCourierFile({ note }: { note?: ImportNote }) {
  const run = note?.id && /^\d+$/.test(note.id) ? note.id : "";
  return (
    <>
      <h2 id="import" className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Import a courier file{" "}<Info>For couriers with no live feed (blueEX, M&amp;P, TCS, Leopards…): upload the courier&apos;s own status file as Excel or CSV. Check the four columns it found and what the statuses read as, then import. The file is checked against GTech and sent to finance as a proposed run. Its delivered and returned show on the cards above once finance accepts it on Finance &gt; Courier.</Info></h2>
      {note?.error ? (
        <Alert variant="error" className="mt-2">
          <AlertDescription className="text-inherit">Not imported: {note.error}</AlertDescription>
        </Alert>
      ) : null}
      {run ? (
        <Alert variant="success" className="mt-2">
          <AlertDescription className="text-inherit">
            Sent to finance: {note?.rows ? `${Number(note.rows).toLocaleString()} rows` : "the file"}{note?.courier ? ` for ${note.courier}` : ""} as run #{run}. It counts once finance accepts it.{" "}
            {note?.finance ? <Link href={`/finance/courier?run=${run}`} className="underline">Check and accept it</Link> : null}
          </AlertDescription>
        </Alert>
      ) : null}
      <CourierFileUpload action={importCourierFileAction} />
    </>
  );
}

/** Every courier's GTech e-com totals for a chosen date range: blueEX and other couriers no longer in use included. */
function CouriersByRange({ history, from, to, live, showMoney }: { history: CourierHistory[]; from: string; to: string; live: string[]; showMoney: boolean }) {
  return (
    <>
      <h2 id="by-range" className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">All couriers by date range</h2>
      <form method="get" action="/ecom-ops" className="mt-2 flex flex-wrap items-end gap-2 text-sm">
        <input type="hidden" name="view" value="couriers" />
        <Label className={DATE_LABEL}>From<Input type="date" name="from" defaultValue={from} className={DATE_INPUT} /></Label>
        <Label className={DATE_LABEL}>To<Input type="date" name="to" defaultValue={to} className={DATE_INPUT} /></Label>
        <Button type="submit" className="h-9 px-3">Show</Button>
        <Link href="/ecom-ops?view=couriers#by-range" className="px-2 py-2 underline">Reset</Link>
      </form>
      <p className="mt-2 text-sm text-muted-foreground">E-com dispatches in GTech from {from} to {to}, by courier, with the returns posted against them. <Info>Any date works, so blueEX (used up to July 2026) shows here. Only PostEx has a live feed; for the other couriers, delivered and returned come from the courier&apos;s own files uploaded in Finance &gt; Courier or under Import a courier file below (the latest file that lists a parcel); the per-parcel checks are in Finance &gt; Courier.</Info></p>
      {history.length ? (
        <div className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {history.map((h) => (
            <Card key={h.courier}>
              <CardContent>
                <div className="flex items-baseline justify-between gap-2">
                  <p className="text-lg font-semibold">{h.courier}</p>
                  <span className="text-xs text-muted-foreground">{h.first} to {h.last}</span>
                </div>
                <p className="text-xs text-muted-foreground">{live.includes(h.courier) ? "Also on the live cards above" : `Not used in the last 60 days · last e-com dispatch ${h.last}`}</p>
                <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
                  <dt>Dispatched</dt><dd className="text-right tabular-nums">{n0(h.dispatched)}</dd>
                  <dt>Returned, posted in GTech</dt><dd className="text-right tabular-nums">{n0(h.returned)}</dd>
                  <dt>Return rate (posted)</dt><dd className="text-right tabular-nums">{h.return_rate == null ? "—" : `${h.return_rate}%`}</dd>
                </dl>
                {h.file ? (
                  <>
                    <StuckAlarm href={live.includes(h.courier) ? undefined : `/ecom-ops?view=couriers&courier=${encodeURIComponent(h.courier)}&state=stuck&from=${from}&to=${to}`} n={h.file.stuck ?? 0} value={h.file.stuck_value} showMoney={showMoney} byFile />
                    <p className="mt-3 border-t pt-2 text-xs text-muted-foreground">Courier&apos;s own files (Finance &gt; Courier)</p>
                    <dl className="mt-1 grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
                      <dt>Delivered</dt><dd className="text-right tabular-nums">{n0(h.file.delivered)}</dd>
                      <dt>Returned</dt><dd className="text-right tabular-nums">{n0(h.file.returned)}</dd>
                      {h.file.open ? (<><dt>Other or no status</dt><dd className="text-right tabular-nums">{n0(h.file.open)}</dd></>) : null}
                      <dt>Not in any file</dt><dd className="text-right tabular-nums">{n0(Math.max(0, h.dispatched - h.file.listed))}</dd>
                    </dl>
                  </>
                ) : <p className="mt-3 border-t pt-2 text-xs text-muted-foreground">No courier file uploaded for these dispatches.</p>}
              </CardContent>
            </Card>
          ))}
        </div>
      ) : (
        <Card className="mt-3">
          <CardContent>No e-com dispatches in GTech for these dates, or GTech did not answer.</CardContent>
        </Card>
      )}
    </>
  );
}

export function CouriersView({ imports, board, courier, state, page, showMoney, history = [], range, older = null, imported }: { imports: boolean; board: Board; courier?: string; state?: string; page: number; showMoney: boolean; history?: CourierHistory[]; range: { from: string; to: string }; older?: OlderParcel[] | null; imported?: ImportNote }) {
  if (courier && older) return <OlderCourierList courier={courier} rows={older} state={state} page={page} range={range} />;
  if (courier) return <CourierList board={board} courier={courier} state={state} page={page} />;
  const olderLink = (c: string, s?: string) => `/ecom-ops?view=couriers&courier=${encodeURIComponent(c)}${s ? `&state=${s}` : ""}&from=${range.from}&to=${range.to}`;
  const p = board.postex;
  const link = (c: string, s?: string) => `/ecom-ops?view=couriers&courier=${encodeURIComponent(c)}${s ? `&state=${s}` : ""}`;
  const isLive = (c: string) => board.couriers.some((x) => x.courier === c);
  // stuck returns: the courier says returned, GTech has no return. Live cards by the courier's feed, older cards by its file.
  const stuck = [
    ...board.couriers.filter((c) => c.not_posted > 0).map((c) => ({ courier: c.courier, n: c.not_posted, value: c.not_posted_value ?? 0, href: link(c.courier, "not_posted") })),
    // a courier with no live feed has only its uploaded file: on a live card (M&P) the parcels are under the date-range cards
    ...history.filter((h) => h.courier !== "PostEx" && (h.file?.stuck ?? 0) > 0).map((h) => ({ courier: `${h.courier} (courier's file)`, n: h.file!.stuck!, value: h.file!.stuck_value ?? 0, href: isLive(h.courier) ? "#by-range" : olderLink(h.courier, "stuck") })),
  ];
  const stuckN = stuck.reduce((a, s) => a + s.n, 0);
  const stuckValue = stuck.reduce((a, s) => a + s.value, 0);
  const lateAll = delayedRows(board);
  const lateBy = board.couriers.map((c) => ({ courier: c.courier, n: lateAll.filter((s) => s.courier === c.courier).length })).filter((x) => x.n > 0);
  return (
    <>
      {lateAll.length ? (
        <Alert variant="warning" role="alert" className="mt-4 rounded-xl border-amber-300 px-4 py-3">
          <AlertDescription className="flex items-start gap-3 text-inherit">
            <span aria-hidden className="text-2xl leading-7">⏱</span>
            <div className="min-w-0 text-sm">
              <p className="font-semibold">{n0(lateAll.length)} parcel{lateAll.length === 1 ? " is" : "s are"} delayed with the courier</p>
              <p className="text-xs">Karachi: not delivered after more than {DELAY_DAYS_KARACHI} days. Other cities: more than {DELAY_DAYS_OTHER} days. Counted from the GTech dispatch date.</p>
              <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
                <Link href="/ecom-ops?view=delayed" className="font-medium underline">All delayed parcels</Link>
                {lateBy.map((x) => <Link key={x.courier} href={`/ecom-ops?view=delayed&courier=${encodeURIComponent(x.courier)}`} className="font-medium underline">{x.courier}: {n0(x.n)}</Link>)}
              </p>
            </div>
          </AlertDescription>
        </Alert>
      ) : null}
      {stuckN ? (
        <Alert variant="error" role="alert" className="mt-4 rounded-xl border-red-300 px-4 py-3 text-red-800">
          <AlertDescription className="flex items-start gap-3 text-inherit">
            <span aria-hidden className="text-2xl leading-7">⚠</span>
            <div className="min-w-0 text-sm">
              <p className="font-semibold">{n0(stuckN)} return{stuckN === 1 ? " is" : "s are"} stuck{showMoney && stuckValue ? ` · ${rs(stuckValue)}` : ""}</p>
              <p className="text-xs">The courier says these parcels were returned, but no return is posted in GTech. Either the parcel has not come back to the warehouse or its return has not been entered.</p>
              <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
                {stuck.map((s) => <Link key={s.courier} href={s.href} className="font-medium underline">{s.courier}: {n0(s.n)}</Link>)}
              </p>
            </div>
          </AlertDescription>
        </Alert>
      ) : null}
      <p className="mt-4 text-sm text-muted-foreground">Every courier, from {board.window.couriers}. <Info>Each GTech dispatch is checked against PostEx (live status) and Shopify. Delivered = the courier says so, Shopify shows it delivered, or Shopify marked the cash-on-delivery order paid. Missing = neither delivered nor returned 30+ days after dispatch. Open a number to see the parcels.</Info></p>
      <div className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {board.couriers.length === 0 ? (
          <Card>
            <CardContent>No GTech e-com dispatches were read. {board.sources.gtech}</CardContent>
          </Card>
        ) : null}
        {board.couriers.map((c) => (
          <Card key={c.courier}>
            <CardContent>
              <div className="flex items-baseline justify-between gap-2">
                <Link href={link(c.courier)} className="text-lg font-semibold underline-offset-2 hover:underline">{c.courier}</Link>
                <span className="text-xs text-muted-foreground">{c.first} to {c.last}</span>
              </div>
              <p className="text-xs text-muted-foreground">{c.source}</p>
              <StuckAlarm href={link(c.courier, "not_posted")} n={c.not_posted} value={c.not_posted_value} showMoney={showMoney} />
              <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
                <dt><Link href={link(c.courier)} className="underline">Dispatched</Link></dt><dd className="text-right tabular-nums">{n0(c.dispatched)}</dd>
                {COURIER_STATES.map((s) => (
                  <Stat key={s.key} href={link(c.courier, s.key)} label={s.label} n={c[s.key]} bad={(s.key === "missing" || s.key === "not_posted") && c[s.key] > 0} />
                ))}
                <dt>Return rate</dt><dd className="text-right tabular-nums">{c.return_rate == null ? "—" : `${c.return_rate}%`}</dd>
                <Stat href={`/ecom-ops?view=delayed&courier=${encodeURIComponent(c.courier)}`} label={`Delayed (Karachi ${DELAY_DAYS_KARACHI}+ d, other ${DELAY_DAYS_OTHER}+ d)`} n={delayedRows(board, c.courier).length} bad={delayedRows(board, c.courier).length > 0} />
                {c.missing ? (<><dt>Missing value</dt><dd className="text-right tabular-nums text-red-700">{rs(c.missing_value)}</dd></>) : null}
              </dl>
            </CardContent>
          </Card>
        ))}
        {/* couriers with no dispatch in the last 60 days (blueEX): GTech totals for the chosen dates + the courier's uploaded file */}
        {history.filter((h) => !board.couriers.some((c) => c.courier === h.courier)).map((h) => (
          <Card key={h.courier}>
            <CardContent>
              <div className="flex items-baseline justify-between gap-2">
                <Link href={olderLink(h.courier)} className="text-lg font-semibold underline-offset-2 hover:underline">{h.courier}</Link>
                <span className="text-xs text-muted-foreground">{h.first} to {h.last}</span>
              </div>
              <p className="text-xs text-muted-foreground"><Info label="How this works">GTech dispatch + the courier&apos;s uploaded file (no live courier feed) · not used in the last 60 days, dates set below</Info></p>
              <StuckAlarm href={olderLink(h.courier, "stuck")} n={h.file?.stuck ?? 0} value={h.file?.stuck_value} showMoney={showMoney} byFile />
              <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
                <dt><Link href={olderLink(h.courier)} className="underline">Dispatched</Link></dt><dd className="text-right tabular-nums">{n0(h.dispatched)}</dd>
                {h.file ? (
                  <>
                    <Stat href={olderLink(h.courier, "delivered")} label="Delivered (courier's file)" n={h.file.delivered} />
                    <Stat href={olderLink(h.courier, "returned")} label="Returned (courier's file)" n={h.file.returned} />
                    {h.file.open ? <Stat href={olderLink(h.courier, "other")} label="Other or no status in the file" n={h.file.open} /> : null}
                    <Stat href={olderLink(h.courier, "unlisted")} label="Not in any courier file" n={Math.max(0, h.dispatched - h.file.listed)} />
                  </>
                ) : (<><dt>Delivered</dt><dd className="text-right text-muted-foreground">no courier file</dd></>)}
                <Stat href={olderLink(h.courier, "posted")} label="Returned, posted in GTech" n={h.returned} />
                <dt>Return rate</dt><dd className="text-right tabular-nums">{h.return_rate == null ? "—" : `${h.return_rate}%`}</dd>
              </dl>
            </CardContent>
          </Card>
        ))}
      </div>

      <CouriersByRange history={history} from={range.from} to={range.to} live={board.couriers.map((c) => c.courier)} showMoney={showMoney} />
      {imports ? <ImportCourierFile note={imported} /> : null}

      <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">PostEx money (PostEx system, live)</h2>
      {!p ? (
        <Card className="mt-2">
          <CardContent>PostEx is {board.sources.postex}. Nothing is filled from an old file.</CardContent>
        </Card>
      ) : !showMoney ? (
        <Card className="mt-2">
          <CardContent>Courier money is not shown to a shop login.</CardContent>
        </Card>
      ) : (
        <>
          <div className="mt-2 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Tile href="/ecom-ops?card=cod_owed" label="PostEx owes us (delivered, not yet paid)" value={rs(p.unsettled.net)} sub={`${n0(p.unsettled.n)} parcels · COD ${rs(p.unsettled.cod)} less PostEx charges${p.unsettled.over7 ? ` · ${n0(p.unsettled.over7)} booked 7+ days ago (${rs(p.unsettled.over7_net)})` : ""}${p.unknown ? ` · ${n0(p.unknown)} not read yet` : ""}`} tone="bad" />
            <Tile href="/ecom-ops?view=couriers&courier=PostEx&state=delivered" label={`Paid to us by PostEx (booked since ${board.window.from})`} value={rs(p.settled.net)} sub={`${n0(p.settled.n)} parcels, net of charges`} tone="good" />
            <Tile href="/ecom-ops?view=couriers&courier=PostEx" label="PostEx charges" value={rs(p.charges.delivered + p.charges.returns)} sub={`${rs(p.charges.per_delivered)} per delivered parcel · return fees ${rs(p.charges.returns)}`} tone="plain" />
            <Tile href="/ecom-ops?view=couriers&courier=PostEx&state=returned" label="Returned (PostEx)" value={p.returns.rate_pct == null ? "—" : `${p.returns.rate_pct}%`} sub={`${n0(p.returns.n)} parcels returned or coming back of ${n0(p.parcels)} booked`} tone="bad" />
          </div>
          <div className="mt-4 grid gap-3 md:grid-cols-2">
            <Card className="py-0">
              <CardContent className="px-0">
                <p className="px-4 py-3 text-sm font-medium">PostEx parcels by status</p>
                <Table>
                  <TableBody>
                    {p.statuses.map((s) => (
                      <TableRow key={s.st}><TableCell>{s.st}</TableCell><TableCell className="text-right tabular-nums">{n0(s.n)}</TableCell></TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
            <Card className="py-0">
              <CardContent className="px-0">
                <p className="px-4 py-3 text-sm font-medium">PostEx payments received (by receipt)</p>
                <Table>
                  <TableHeader><TableRow><TableHead>Receipt</TableHead><TableHead>Paid on</TableHead><TableHead className="text-right">Parcels</TableHead><TableHead className="text-right">Net</TableHead></TableRow></TableHeader>
                  <TableBody>
                    {p.receipts.length === 0 ? <TableRow><TableCell colSpan={4} className="text-muted-foreground">No settled parcel read yet.</TableCell></TableRow> : p.receipts.map((c) => (
                      <TableRow key={c.cpr}><TableCell>{c.cpr}</TableCell><TableCell>{c.date}</TableCell><TableCell className="text-right tabular-nums">{n0(c.n)}</TableCell><TableCell className="text-right tabular-nums">{rs(c.net)}</TableCell></TableRow>
                    ))}
                  </TableBody>
                </Table>
                <p className="px-4 py-3 text-xs text-muted-foreground">Match these to the bank in Finance, Courier reconciliation.</p>
              </CardContent>
            </Card>
          </div>
        </>
      )}
      <Sources board={board} />
    </>
  );
}

/** CSV and Excel downloads of the list on screen (every row, not only this page). */
function Downloads({ href }: { href: string }) {
  return (
    <span className="ml-auto flex gap-3 text-sm">
      <a href={href} className="underline">Download CSV</a>
      <a href={`${href}&format=xlsx`} className="underline">Download Excel</a>
    </span>
  );
}

/** The alarm on a courier card: returns the courier says came back that GTech has no return for. Opens the parcels. */
function StuckAlarm({ href, n, value, showMoney, byFile }: { href?: string; n: number; value?: number; showMoney: boolean; byFile?: boolean }) {
  if (!n) return null;
  const box = "border-red-300 px-3 text-red-800";
  const body = (
    <AlertDescription className="flex items-start gap-2 text-inherit">
      <span aria-hidden className="text-lg leading-6">⚠</span>
      <span className="min-w-0">
        <span className="block text-sm font-semibold">{n0(n)} return{n === 1 ? "" : "s"} stuck{showMoney && value ? ` · ${rs(value)}` : ""}</span>
        <span className="block text-xs">{byFile ? "The courier's file says returned" : "The courier says returned"}, but no return is posted in GTech.{href ? " Open the parcels →" : " The parcels are listed in Finance > Courier."}</span>
      </span>
    </AlertDescription>
  );
  // as a link the whole box is pressed; the link keeps the alert role, so the box inside takes none
  return href ? (
    <Link href={href} role="alert" className="mt-3 block rounded-lg">
      <Alert variant="error" role="presentation" className={`${box} transition hover:border-red-500`}>{body}</Alert>
    </Link>
  ) : (
    <Alert variant="error" role="alert" className={`mt-3 ${box}`}>{body}</Alert>
  );
}

function Stat({ href, label, n, bad }: { href: string; label: string; n: number; bad?: boolean }) {
  return (
    <>
      <dt><Link href={href} className="underline">{label}</Link></dt>
      <dd className={`text-right tabular-nums ${bad ? "font-semibold text-red-700" : ""}`}>{n0(n)}</dd>
    </>
  );
}

/** The parcels behind an older courier's card (blueEX): GTech dispatches of the chosen dates with the courier file's word. */
function OlderCourierList({ courier, rows: all, state, page, range }: { courier: string; rows: OlderParcel[]; state?: string; page: number; range: { from: string; to: string } }) {
  const st = OLDER_COURIER_STATES.find((s) => s.key === state);
  const rows = olderRows(all, st?.key);
  const list = slicePage(rows, page);
  const keep = { view: "couriers", courier, state: st?.key, from: range.from, to: range.to };
  const href = (s: string) => `/ecom-ops?view=couriers&courier=${encodeURIComponent(courier)}${s ? `&state=${s}` : ""}&from=${range.from}&to=${range.to}`;
  const word = { delivered: "Delivered", returned: "Returned", other: "Other or no status", unlisted: "Not in any file" };
  return (
    <>
      <p className="mt-4 text-sm"><Link href={`/ecom-ops?view=couriers&from=${range.from}&to=${range.to}`} className="underline">← All couriers</Link></p>
      <div className="mt-2 flex flex-wrap items-baseline gap-x-3">
        <h2 className="text-lg font-semibold">{courier} · {st ? st.label : "All dispatches"}</h2>
        <span className="text-2xl font-semibold tabular-nums">{n0(rows.length)}</span>
        <Downloads href={`/ecom-ops/export?courier=${encodeURIComponent(courier)}${st ? `&state=${st.key}` : ""}&from=${range.from}&to=${range.to}`} />
      </div>
      <p className="mt-1 text-sm text-muted-foreground">GTech e-com dispatches from {range.from} to {range.to}. <Info>The courier status is from the latest file finance uploaded in Finance &gt; Courier that lists the parcel; this courier has no live feed.</Info></p>
      <LinkTabs label="Parcels" className={WRAP_TABS} items={[{ key: "", label: "All" }, ...OLDER_COURIER_STATES].map((s) => ({ href: href(s.key), label: s.label, current: (st?.key ?? "") === s.key }))} />
      <Card className="mt-3 py-0">
        <CardContent className="px-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Dispatched</TableHead><TableHead>GTech challan</TableHead><TableHead>Order</TableHead><TableHead>CN</TableHead>
                <TableHead>Courier&apos;s file</TableHead><TableHead className="text-right">Amount</TableHead><TableHead>GTech return</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.rows.length === 0 ? <TableRow><TableCell colSpan={7} className="text-muted-foreground">Nothing in this list.</TableCell></TableRow> : list.rows.map((r) => (
                <TableRow key={r.dc}>
                  <TableCell className="whitespace-nowrap">{r.date}</TableCell><TableCell>{r.dc}</TableCell><TableCell>{r.order || "—"}</TableCell><TableCell>{r.cn || "—"}</TableCell>
                  <TableCell className={r.file === "unlisted" ? "text-muted-foreground" : ""}>{word[r.file]}</TableCell>
                  <TableCell className="text-right tabular-nums">{rs(r.amount)}</TableCell>
                  <TableCell className="whitespace-nowrap">{r.retDc ? `${r.retDc} · ${r.retDate}` : "—"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      <Pager {...list} href={(n) => pageHref("/ecom-ops", keep, n)} />
    </>
  );
}

function CourierList({ board, courier, state, page }: { board: Board; courier: string; state?: string; page: number }) {
  const st = COURIER_STATES.find((s) => s.key === state);
  const lateOnly = state === "delayed";
  const rows = courierRows(board, courier, lateOnly ? "delayed" : st?.key);
  const list = slicePage(rows, page);
  const keep = { view: "couriers", courier, state: lateOnly ? "delayed" : st?.key };
  return (
    <>
      <p className="mt-4 text-sm"><Link href="/ecom-ops?view=couriers" className="underline">← All couriers</Link></p>
      <div className="mt-2 flex flex-wrap items-baseline gap-x-3">
        <h2 className="text-lg font-semibold">{courier} · {lateOnly ? "Delayed parcels" : st ? st.label : "All dispatches"}</h2>
        <span className="text-2xl font-semibold tabular-nums">{n0(rows.length)}</span>
        <Downloads href={`/ecom-ops/export?courier=${encodeURIComponent(courier)}${lateOnly ? "&state=delayed" : st ? `&state=${st.key}` : ""}`} />
      </div>
      <LinkTabs
        label="Parcels"
        className={WRAP_TABS}
        items={[{ key: "", label: "All" }, ...COURIER_STATES, { key: "delayed", label: "Delayed" }].map((s) => ({
          href: `/ecom-ops?view=couriers&courier=${encodeURIComponent(courier)}${s.key ? `&state=${s.key}` : ""}`,
          label: s.label,
          current: (lateOnly ? "delayed" : st?.key ?? "") === s.key,
        }))}
      />
      <Card className="mt-3 py-0">
        <CardContent className="px-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Dispatched</TableHead><TableHead>GTech challan</TableHead><TableHead>Order</TableHead><TableHead>Customer</TableHead><TableHead>CN</TableHead>
                <TableHead>Courier status</TableHead><TableHead>Shopify</TableHead><TableHead className="text-right">Age (days)</TableHead><TableHead className="text-right">Amount</TableHead><TableHead>GTech return</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.rows.length === 0 ? <TableRow><TableCell colSpan={10} className="text-muted-foreground">Nothing in this list.</TableCell></TableRow> : list.rows.map((s) => (
                <TableRow key={s.dc} className={isDelayed(s) ? "bg-amber-50 hover:bg-amber-100" : undefined}>
                  <TableCell className="whitespace-nowrap">{s.date}</TableCell><TableCell>{s.dc}</TableCell><TableCell>{s.order || "—"}</TableCell>
                  <TableCell>{s.contact || "—"}{s.city ? <span className="block text-xs text-muted-foreground">{s.city}</span> : null}{s.phone ? <a href={`tel:${s.phone}`} className="block text-xs underline">{s.phone}</a> : null}</TableCell>
                  <TableCell>{s.cn || "—"}</TableCell>
                  <TableCell>{s.status || "—"}<span className="block text-xs text-muted-foreground">{COURIER_STATES.find((x) => x.key === s.state)?.label}</span></TableCell>
                  <TableCell className="text-xs">{s.shopify}</TableCell>
                  <TableCell className={`text-right tabular-nums ${isDelayed(s) ? "font-semibold text-amber-800" : ""}`}>{s.days}{isDelayed(s) ? <span className="block text-xs font-normal">delayed</span> : null}</TableCell><TableCell className="text-right tabular-nums">{rs(s.amount)}</TableCell>
                  <TableCell className="whitespace-nowrap">{s.retDate ? `${s.retDc} · ${s.retDate}` : "—"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      <Pager {...list} href={(n) => pageHref("/ecom-ops", keep, n)} />
    </>
  );
}

/** The Delayed parcels tab: every parcel still with its courier past the limit (Karachi over 5 days, other cities over 6), worst first. */
export function DelayedView({ board, courier, page }: { board: Board; courier?: string; page: number }) {
  const all = delayedRows(board);
  const rows = courier ? all.filter((s) => s.courier === courier) : all;
  const list = slicePage(rows, page);
  const keep = { view: "delayed", courier };
  const tab = (c: string, label: string, n: number) => ({ href: `/ecom-ops?view=delayed${c ? `&courier=${encodeURIComponent(c)}` : ""}`, label: `${label} · ${n0(n)}`, current: (courier ?? "") === c });
  const over = (s: CourierShip) => s.days - delayLimit(s.city);
  return (
    <>
      <div className="mt-4 flex flex-wrap items-baseline gap-x-3">
        <h2 className="text-lg font-semibold">Delayed parcels{courier ? ` · ${courier}` : ""}</h2>
        <span className="text-2xl font-semibold tabular-nums">{n0(rows.length)}</span>
        {courier ? <Downloads href={`/ecom-ops/export?courier=${encodeURIComponent(courier)}&state=delayed`} /> : null}
      </div>
      <p className="mt-1 text-sm text-muted-foreground">
        Not delivered and not returned: Karachi after more than {DELAY_DAYS_KARACHI} days, every other city after more than {DELAY_DAYS_OTHER} days. Age is counted in days from the GTech dispatch date.
        A parcel whose city is not known (its order is outside the 60-day Shopify pull) is held to the {DELAY_DAYS_OTHER}-day limit. Most days over the limit first.
      </p>
      <LinkTabs label="Courier" className={WRAP_TABS} items={[tab("", "All couriers", all.length), ...board.couriers.map((c) => tab(c.courier, c.courier, all.filter((s) => s.courier === c.courier).length))]} />
      <Card className="mt-3 py-0">
        <CardContent className="px-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="text-right">Age (days)</TableHead><TableHead>Over by</TableHead><TableHead>Courier</TableHead><TableHead>Dispatched</TableHead><TableHead>Order</TableHead>
                <TableHead>Customer · city</TableHead><TableHead>CN</TableHead><TableHead>Courier status</TableHead><TableHead className="text-right">Amount</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.rows.length === 0 ? <TableRow><TableCell colSpan={9} className="text-muted-foreground">No delayed parcels.</TableCell></TableRow> : list.rows.map((s) => (
                <TableRow key={`${s.courier}-${s.dc}`} className="bg-amber-50 hover:bg-amber-100">
                  <TableCell className="text-right text-base font-semibold tabular-nums text-amber-800">{s.days}</TableCell>
                  <TableCell className="whitespace-nowrap text-xs text-amber-900">{over(s)} d over the {delayLimit(s.city)}-day limit{s.state === "missing" ? " · missing" : ""}</TableCell>
                  <TableCell>{s.courier}</TableCell>
                  <TableCell className="whitespace-nowrap">{s.date}<span className="block text-xs text-muted-foreground">{s.dc}</span></TableCell>
                  <TableCell>{s.order || "—"}</TableCell>
                  <TableCell>{s.contact || "—"}<span className="block text-xs text-muted-foreground">{s.city || "city not known"}</span>{s.phone ? <a href={`tel:${s.phone}`} className="block text-xs underline">{s.phone}</a> : null}</TableCell>
                  <TableCell>{s.cn || "—"}</TableCell>
                  <TableCell>{s.status || "—"}</TableCell>
                  <TableCell className="text-right tabular-nums">{rs(s.amount)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      <Pager {...list} href={(n) => pageHref("/ecom-ops", keep, n)} />
    </>
  );
}
