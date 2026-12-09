import { TRANSPORT_BILL_LABEL, TRANSPORT_KINDS, TRANSPORT_KIND_LABEL, TRANSPORT_LINE_LABEL, TRANSPORT_STATUSES, TRANSPORT_STATUS_LABEL, TRANSPORT_VIEWS, TRANSPORT_VIEW_LABEL } from "@/lib/constants";
import { NavMenu } from "@/components/nav-menu";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { Shell } from "@/components/shell";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getWarehouseTransport, transportHref } from "@/lib/live/warehouse-transport";
import { BillActions, BillForm, RateCardForm, RemoveTripForm, TransportNotice, TripForm } from "@/components/transport-forms";
import { canOpen } from "@/lib/access";
import { getTransportBill } from "@/lib/records/transport-bills";
import { requireUser } from "@/lib/session";

export const dynamic = "force-dynamic";

const num = new Intl.NumberFormat("en-PK");
const rs = new Intl.NumberFormat("en-PK", { style: "currency", currency: "PKR", maximumFractionDigits: 0 });

function when(day: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return "—";
  return new Date(day + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}

function tone(status: string) {
  if (status === "received" || status === "matched" || status === "paid" || status === "verified") return "text-emerald-700";
  if (status === "in transit" || status === "partly received" || status === "rate-diff" || status === "draft") return "text-amber-700";
  if (status === "duplicate" || status === "unknown" || status === "disputed") return "text-red-700";
  return "text-muted-foreground";
}

export default async function WarehouseTransportPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string; view?: string; status?: string; kind?: string; q?: string; page?: string; gap?: string; trip?: string; log?: string; saved?: string; e?: string; m?: string; edit?: string }>;
}) {
  const email = await requireUser();
  const raw = await searchParams;
  const data = await getWarehouseTransport(raw);
  // Finance verifies and pays; the warehouse or finance can dispute. Edits open on the bill view with ?edit=<id>.
  const canPay = canOpen(email, "finance");
  const canDispute = canPay || canOpen(email, "warehouse");
  const editing = raw.edit && data.view === "bill" ? await getTransportBill(raw.edit).catch(() => null) : null;
  const moves = slicePage(data.moves, readPage(raw.page));
  const loose = slicePage(data.loose, readPage(raw.gap));
  const trips = slicePage(data.trips, readPage(raw.trip));
  const logged = slicePage(data.entries, readPage(raw.log));
  const query = { month: data.month, view: data.view === "track" ? undefined : data.view, status: data.status || undefined, kind: data.kind || undefined, q: data.q || undefined };
  const open = data.monthOpen;

  return (
    <Shell title="Transport" email={email}>
      <p className="mt-4 text-sm text-muted-foreground">
        Gate passes that are not courier parcels, the transfers they carried, and whether the shop has received them. A trip is one date and one destination. Freight charged for the trip is on this page. Product cost is not. Logging and removing trips is done below. Vendor bills and the rate card are entered on the bill check.
        {data.generated ? ` Saved ${when(data.generated.slice(0, 10))}. Open trips are counted to today.` : ""}
      </p>
      {data.error ? <p className="mt-4 rounded-xl bg-card p-4 text-sm ring-1 ring-foreground/10">{data.error}</p> : null}
      <TransportNotice flag={raw.saved ? "saved" : raw.e} message={raw.m} />
      <TripForm />
      <RemoveTripForm />
      <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <div className="rounded-xl bg-card p-4 ring-1 ring-foreground/10"><p className="text-xs uppercase tracking-wide text-muted-foreground">Gate passes, 30 days</p><p className="mt-1 text-2xl font-semibold tabular-nums">{num.format(data.passes30)}</p><p className="text-sm text-muted-foreground">{num.format(data.trips30)} trips · {num.format(data.shops30)} to shops · {num.format(data.units30)} CMT · {num.format(data.pieces30)} pieces</p></div>
        <div className="rounded-xl bg-card p-4 ring-1 ring-foreground/10"><p className="text-xs uppercase tracking-wide text-muted-foreground">Not fully received</p><p className="mt-1 text-2xl font-semibold tabular-nums">{num.format(data.transit)}</p><p className="text-sm text-muted-foreground">{num.format(data.transitPieces)} pieces still on the way</p></div>
        <div className="rounded-xl bg-card p-4 ring-1 ring-foreground/10"><p className="text-xs uppercase tracking-wide text-muted-foreground">Open more than 7 days</p><p className="mt-1 text-2xl font-semibold tabular-nums">{num.format(data.late)}</p></div>
        <div className="rounded-xl bg-card p-4 ring-1 ring-foreground/10"><p className="text-xs uppercase tracking-wide text-muted-foreground">Received, 30 days</p><p className="mt-1 text-2xl font-semibold tabular-nums">{num.format(data.received30)}</p><p className="text-sm text-muted-foreground">{data.avgDays ? `Average ${data.avgDays} days` : "No average yet"}</p></div>
        <div className="rounded-xl bg-card p-4 ring-1 ring-foreground/10"><p className="text-xs uppercase tracking-wide text-muted-foreground">Bill · {data.month}</p><p className="mt-1 text-2xl font-semibold tabular-nums">{data.bills.length ? rs.format(data.bills[data.bills.length - 1].payable) : "—"}</p><p className="text-sm text-muted-foreground">{data.bills.length ? `${data.bills[data.bills.length - 1].issues} issues` : `${num.format(data.trips.length)} trips, no bill`}</p></div>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <NavMenu label="Month" items={data.months.map((month) => ({ href: transportHref({ month, view: data.view, status: data.status, kind: data.kind, q: data.q }), label: month, current: data.month === month }))} />
        <NavMenu label="Show" items={TRANSPORT_VIEWS.map((view) => ({ href: transportHref({ month: data.month, view, status: data.status, kind: data.kind, q: data.q }), label: TRANSPORT_VIEW_LABEL[view], current: data.view === view }))} />
        {data.view === "track" ? <NavMenu label="Status" items={TRANSPORT_STATUSES.map((status) => ({ href: transportHref({ month: data.month, view: data.view, status, kind: data.kind, q: data.q }), label: TRANSPORT_STATUS_LABEL[status], current: data.status === status }))} /> : null}
        {data.view === "track" ? <NavMenu label="Load" items={TRANSPORT_KINDS.map((kind) => ({ href: transportHref({ month: data.month, view: data.view, status: data.status, kind, q: data.q }), label: TRANSPORT_KIND_LABEL[kind], current: data.kind === kind }))} /> : null}
      </div>
      {data.view === "track" ? (
        <>
          <form action="/warehouse/transport" className="mt-3 flex flex-wrap items-end gap-2">
            <input type="hidden" name="month" value={data.month} />
            {data.status ? <input type="hidden" name="status" value={data.status} /> : null}
            {data.kind ? <input type="hidden" name="kind" value={data.kind} /> : null}
            <label className="text-sm">Search <input name="q" defaultValue={data.q} placeholder="Gate pass, shop, transfer, driver" className="ml-1 rounded-md border bg-background px-2 py-1" /></label>
            <Button type="submit" variant="outline">Search</Button>
          </form>
          <p className="mt-3 text-sm text-muted-foreground">{num.format(moves.total)} of {num.format(data.monthPasses)} gate passes in {data.month} · {num.format(open)} not fully received · {num.format(data.monthPieces)} pieces.</p>
          <div className="mt-3 overflow-x-auto rounded-xl bg-card ring-1 ring-foreground/10">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Gate pass</TableHead>
                  <TableHead>Load</TableHead>
                  <TableHead>Destination</TableHead>
                  <TableHead className="text-right">Pieces</TableHead>
                  <TableHead className="text-right">Cartons</TableHead>
                  <TableHead>Vehicle</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Days</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {moves.rows.map((row) => (
                  <TableRow key={row.gp}>
                    <TableCell>{when(row.date)}</TableCell>
                    <TableCell>
                      <span className="font-medium">{row.gp}</span>
                      <span className="block text-muted-foreground">{row.type}{row.carrier ? ` · ${row.carrier}` : ""}</span>
                      {row.stis.length ? <span className="block text-muted-foreground">{row.stis.map((item) => `${item.issue} ${item.from || "?"} → ${item.to || "?"} · ${num.format(item.units)} · ${item.received ? when(item.received) : item.status}`).join(" · ")}</span> : null}
                      {row.description || row.remarks ? <span className="block text-muted-foreground">{[row.description, row.remarks].filter(Boolean).join(" · ")}</span> : null}
                    </TableCell>
                    <TableCell>{TRANSPORT_KIND_LABEL[row.kind] || row.kind}</TableCell>
                    <TableCell>{row.destination || "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">{num.format(row.pcs)}</TableCell>
                    <TableCell className="text-right tabular-nums">{row.cartons ? num.format(row.cartons) : "—"}</TableCell>
                    <TableCell>{[row.vehicle, row.driver].filter(Boolean).join(" · ") || "—"}</TableCell>
                    <TableCell className={tone(row.status)}>{TRANSPORT_STATUS_LABEL[row.status as "received"] || row.status}</TableCell>
                    <TableCell className={`text-right tabular-nums ${(row.status === "in transit" || row.status === "partly received") && row.days > 7 ? "text-red-700" : ""}`}>{num.format(row.days)}</TableCell>
                  </TableRow>
                ))}
                {!moves.total ? <TableRow><TableCell colSpan={9} className="text-muted-foreground">No gate passes in this view.</TableCell></TableRow> : null}
              </TableBody>
            </Table>
          </div>
          <Pager {...moves} href={(n) => pageHref("/warehouse/transport", query, n)} />
          <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Transfers with no gate pass</h2>
          <p className="mt-1 text-sm text-muted-foreground">Shops do not raise a gate pass, so a shop-to-shop or shop-to-factory move shows up here. A factory or warehouse origin here means the stock left without the gate pass naming the transfer.</p>
          <div className="mt-3 overflow-x-auto rounded-xl bg-card ring-1 ring-foreground/10">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Transfer</TableHead>
                  <TableHead>Issued</TableHead>
                  <TableHead>From</TableHead>
                  <TableHead>To</TableHead>
                  <TableHead className="text-right">Pieces</TableHead>
                  <TableHead>Received</TableHead>
                  <TableHead>Vehicle</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loose.rows.map((row) => (
                  <TableRow key={row.issue}>
                    <TableCell className="font-medium">{row.issue}</TableCell>
                    <TableCell>{when(row.date)}</TableCell>
                    <TableCell>{row.from}</TableCell>
                    <TableCell>{row.to}</TableCell>
                    <TableCell className="text-right tabular-nums">{num.format(row.units)}</TableCell>
                    <TableCell className={row.received ? "" : "text-amber-700"}>{row.received ? when(row.received) : "Not received"}</TableCell>
                    <TableCell>{[row.vehicle, row.driver].filter(Boolean).join(" · ") || "—"}</TableCell>
                  </TableRow>
                ))}
                {!loose.total ? <TableRow><TableCell colSpan={7} className="text-muted-foreground">Every transfer this month sits on a gate pass.</TableCell></TableRow> : null}
              </TableBody>
            </Table>
          </div>
          <Pager {...loose} href={(n) => pageHref("/warehouse/transport", query, n, "gap")} />
        </>
      ) : null}
      {data.view === "logged" ? (
        <>
          <p className="mt-3 text-sm text-muted-foreground">{num.format(data.entries.length)} logged in {data.month} · charges {rs.format(data.loggedCharges)}. A new trip is still entered on the current dashboard.</p>
          <div className="mt-3 overflow-x-auto rounded-xl bg-card ring-1 ring-foreground/10">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Trip</TableHead>
                  <TableHead>Route</TableHead>
                  <TableHead>Goods</TableHead>
                  <TableHead>Gate pass</TableHead>
                  <TableHead className="text-right">Charge</TableHead>
                  <TableHead>Vehicle</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {logged.rows.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell>{when(row.date)}</TableCell>
                    <TableCell>E-{row.id}</TableCell>
                    <TableCell>{row.pickup || "—"} → {row.destination}</TableCell>
                    <TableCell>{row.goods}{row.remarks ? <span className="block text-muted-foreground">{row.remarks}</span> : null}</TableCell>
                    <TableCell>{row.gp || "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">{row.charges ? rs.format(row.charges) : "—"}</TableCell>
                    <TableCell>{row.vehicle || "—"}</TableCell>
                  </TableRow>
                ))}
                {!logged.total ? <TableRow><TableCell colSpan={7} className="text-muted-foreground">No trips logged this month.</TableCell></TableRow> : null}
              </TableBody>
            </Table>
          </div>
          <Pager {...logged} href={(n) => pageHref("/warehouse/transport", query, n, "log")} />
        </>
      ) : null}
      {data.view === "bill" ? (
        <>
          <p className="mt-3 text-sm text-muted-foreground">{num.format(trips.total)} trips in {data.month} · charges logged {rs.format(data.trips.reduce((sum, row) => sum + row.charges, 0))} · {num.format(data.trips.filter((row) => !row.billed.length).length)} not on a bill. Bills are saved as drafts. Finance verifies and marks them paid here. The warehouse can dispute or edit a bill until it is paid.</p>
          <div className="mt-3 overflow-x-auto rounded-xl bg-card ring-1 ring-foreground/10">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Destination</TableHead>
                  <TableHead>Gate passes</TableHead>
                  <TableHead>No gate pass</TableHead>
                  <TableHead>Logged</TableHead>
                  <TableHead className="text-right">Pieces</TableHead>
                  <TableHead className="text-right">Charge</TableHead>
                  <TableHead>On the bill</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {trips.rows.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell>{when(row.date)}</TableCell>
                    <TableCell>{row.destination}<span className="block text-muted-foreground">{row.kinds.map((item) => TRANSPORT_KIND_LABEL[item] || item).join(", ")}</span></TableCell>
                    <TableCell>{row.gps.join(", ") || "—"}</TableCell>
                    <TableCell>{row.stis.join(", ") || "—"}{row.origins.length ? <span className="block text-muted-foreground">from {row.origins.join(", ")}</span> : null}</TableCell>
                    <TableCell>{row.entries.map((id) => `E-${id}`).join(", ") || "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">{num.format(row.pcs)}</TableCell>
                    <TableCell className="text-right tabular-nums">{row.charges ? rs.format(row.charges) : "Not logged"}</TableCell>
                    <TableCell className={row.billed.length ? "" : "text-amber-700"}>{row.billed.length ? row.billed.map((item) => `${rs.format(item.amount)} ${TRANSPORT_LINE_LABEL[item.status] || item.status}`).join(", ") : "Not billed"}</TableCell>
                  </TableRow>
                ))}
                {!trips.total ? <TableRow><TableCell colSpan={8} className="text-muted-foreground">No trips this month.</TableCell></TableRow> : null}
              </TableBody>
            </Table>
          </div>
          <Pager {...trips} href={(n) => pageHref("/warehouse/transport", query, n, "trip")} />
          <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Bills recorded</h2>
          <div className="mt-3 overflow-x-auto rounded-xl bg-card ring-1 ring-foreground/10">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Bill</TableHead>
                  <TableHead className="text-right">Billed</TableHead>
                  <TableHead className="text-right">Matched</TableHead>
                  <TableHead className="text-right">Issues</TableHead>
                  <TableHead className="text-right">Not billed</TableHead>
                  <TableHead className="text-right">Payable</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.bills.map((bill) => (
                  <TableRow key={bill.id}>
                    <TableCell>{bill.vendor || "—"}{bill.no ? ` · ${bill.no}` : ""}<span className="block text-muted-foreground">{bill.date ? when(bill.date) : "No bill date"}{bill.ties ? "" : " · the lines do not add up to the bill total"}</span></TableCell>
                    <TableCell className="text-right tabular-nums">{rs.format(bill.linesTotal)}</TableCell>
                    <TableCell className="text-right tabular-nums">{bill.matched}/{bill.lines}</TableCell>
                    <TableCell className={`text-right tabular-nums ${bill.issues ? "text-red-700" : ""}`}>{num.format(bill.issues)}</TableCell>
                    <TableCell className="text-right tabular-nums">{num.format(bill.pending)}</TableCell>
                    <TableCell className="text-right tabular-nums">{rs.format(bill.payable)}</TableCell>
                    <TableCell className={tone(bill.status)}>{TRANSPORT_BILL_LABEL[bill.status] || bill.status}</TableCell>
                    <TableCell><BillActions bill={{ id: bill.id, status: bill.status }} canPay={canPay} canDispute={canDispute} payable={bill.payable} /></TableCell>
                  </TableRow>
                ))}
                {!data.bills.length ? <TableRow><TableCell colSpan={8} className="text-muted-foreground">No bill recorded for {data.month}.</TableCell></TableRow> : null}
              </TableBody>
            </Table>
          </div>
          {editing ? (
            <>
              <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Edit a bill</h2>
              {editing.status === "paid" ? <p className="mt-3 text-sm">This bill is paid, so it cannot be edited.</p> : <BillForm bill={editing} />}
            </>
          ) : (
            <>
              <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Record a bill</h2>
              <BillForm />
            </>
          )}
          <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Rate card</h2>
          <p className="mt-1 text-sm text-muted-foreground">{data.rates.length ? `${data.rates.length} destinations${data.rateAt ? `, saved ${when(data.rateAt)}` : ""}.` : "No agreed rate yet. Until one is saved, the check uses the charge logged on the trip."}</p>
          {data.rates.length ? <p className="mt-2 text-sm">{data.rates.map((row) => `${row.destination} ${rs.format(row.rate)}`).join(" · ")}</p> : null}
          <RateCardForm rates={data.rates} />
        </>
      ) : null}
    </Shell>
  );
}
