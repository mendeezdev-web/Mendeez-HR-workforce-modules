import { CARD, CARD_ENTRIES_PANEL_INPUT as INPUT, CARD_ENTRIES_PANEL_LABEL as LABEL, ISO_DATE_STRICT_RE } from "@/lib/constants";
import type { AedLine, AedRow, AedVendor, AedVendorSummary } from "@/lib/types";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { AedStatementUpload } from "@/components/aed-statement-upload";
import { canOpen } from "@/lib/access";
import { canEnterCard, canReviewCard } from "@/lib/live/card-entries";
import { liveVendors, readAed, toUsd, vendorSummary } from "@/lib/live/aed-vendors";
import {
  addAedRowAction, addAedVendorAction, deleteAedRowAction, deleteAedVendorAction, editAedRowAction, editAedVendorAction,
  importAedStatementAction, reviewAedAction, setAedRateAction,
} from "@/lib/actions/aed-vendors";
import { pktToday } from "@/lib/services/dates";
import { canSeeCardBalances } from "./cards";
import { Notice } from "./tabs";

const aed = (n: number) => `AED ${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const usd = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const pkr = (n: number | null | undefined) => (n == null ? "—" : `PKR ${Math.round(n).toLocaleString("en-PK")}`);
const H2 = "mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground";
const BTN = "cursor-pointer rounded-lg px-3 py-1.5 text-sm ring-1 ring-foreground/15 hover:bg-muted";

function Tile({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "red" | "green" | "amber" }) {
  const color = tone === "red" ? "text-red-700" : tone === "green" ? "text-emerald-700" : tone === "amber" ? "text-amber-700" : "";
  return (
    <div className={CARD}>
      <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className={`mt-1 text-2xl font-semibold tabular-nums ${color}`}>{value}</p>
      {sub ? <p className="mt-1 whitespace-pre-line text-xs text-muted-foreground">{sub}</p> : null}
    </div>
  );
}

function Message({ error, done }: { error?: string; done?: string }) {
  if (error) return <p className="mt-4 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>;
  if (done) return <p className="mt-4 rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{done}</p>;
  return null;
}

function VendorFields({ v }: { v?: AedVendor }) {
  return (
    <>
      <label className={LABEL}>Vendor name<input name="name" required maxLength={60} defaultValue={v?.name ?? ""} className={`${INPUT} w-52`} /></label>
      <label className={LABEL}>Commission %<input name="commission" inputMode="decimal" defaultValue={v ? String(v.commission_pct) : "0"} className={`${INPUT} w-20`} /></label>
      <label className={LABEL}>Card (last 4 digits)<input name="card" inputMode="numeric" maxLength={19} defaultValue={v?.card4 ?? ""} placeholder="e.g. 5308" className={`${INPUT} w-28`} /></label>
      <label className={LABEL}>Previous balance (AED)<input name="opening" inputMode="decimal" defaultValue={v ? String(v.opening_aed) : ""} placeholder="0" className={`${INPUT} w-32`} /></label>
      <label className={LABEL}>Note<input name="note" maxLength={200} defaultValue={v?.note ?? ""} placeholder="optional" className={`${INPUT} w-56`} /></label>
    </>
  );
}

function RowFields({ r, kind }: { r?: AedRow; kind: "credit" | "debit" }) {
  return (
    <>
      <input type="hidden" name="kind" value={kind} />
      <label className={LABEL}>Date<input type="date" name="d" required defaultValue={r?.d ?? pktToday()} max={pktToday()} className={INPUT} /></label>
      <label className={LABEL}>{kind === "debit" ? "Spent on" : "Description"}<input name="desc" required={kind === "debit"} maxLength={80} defaultValue={r?.desc ?? (kind === "credit" ? "Bank Transfer" : "")} placeholder={kind === "debit" ? "e.g. Facebook ads" : ""} className={`${INPUT} w-48`} /></label>
      <label className={LABEL}>{kind === "debit" ? "AED spent" : "AED credited"}<input name="aed" required inputMode="decimal" defaultValue={r ? String(r.aed) : ""} placeholder="0.00" className={`${INPUT} w-28`} /></label>
      {kind === "credit" ? (
        <label className={LABEL}>Rupees paid (with commission)<input name="pkr" inputMode="numeric" defaultValue={r?.pkr != null ? String(r.pkr) : ""} placeholder="e.g. 500000" className={`${INPUT} w-36`} /></label>
      ) : null}
      <label className={LABEL}>Tracking id<input name="ref" maxLength={40} defaultValue={r?.ref ?? ""} placeholder="optional" className={`${INPUT} w-32`} /></label>
      <label className={LABEL}>Note<input name="note" maxLength={200} defaultValue={r?.note ?? ""} placeholder="optional" className={`${INPUT} w-48`} /></label>
    </>
  );
}

function rowStatus(r: AedLine) {
  if (r.reviewed_at) return <span className="text-emerald-700">Reviewed by {r.reviewed_by}</span>;
  if (r.query) return <span className="text-red-700">Query from {r.query_by}: {r.query}</span>;
  return <span className="text-amber-700">Awaiting finance review</span>;
}

// ---------- the list of vendors ----------

function Overview({ sums, enter, back }: { sums: AedVendorSummary[]; enter: boolean; back: string }) {
  const total = sums.reduce((a, s) => a + s.balance, 0);
  const totalPkr = sums.reduce((a, s) => (a == null || !s.rate ? null : a + s.balance * s.rate.rate), 0 as number | null);
  const mtd = sums.reduce((a, s) => a + s.mtd.aed, 0);
  const open = sums.reduce((a, s) => a + s.open, 0);
  return (
    <>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Tile label="Vendors" value={String(sums.length)} />
        <Tile label="Balance, all vendors" value={aed(total)} sub={`≈ ${pkr(totalPkr)} at each vendor's latest rate\n≈ ${usd(toUsd(total))}`} tone={total < 0 ? "red" : "green"} />
        <Tile label={`Spent this month (${sums[0]?.mtd.month ?? pktToday().slice(0, 7)})`} value={aed(mtd)} tone="red" />
        <Tile label="Rows awaiting finance" value={String(open)} tone={open ? "amber" : undefined} />
      </div>
      <h2 className={H2}>Vendors</h2>
      {sums.length ? (
        <div className="mt-2 overflow-x-auto rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Vendor</TableHead>
                <TableHead>Card</TableHead>
                <TableHead className="text-right">Commission</TableHead>
                <TableHead className="text-right">Balance</TableHead>
                <TableHead className="text-right">≈ PKR</TableHead>
                <TableHead className="text-right">Rate</TableHead>
                <TableHead className="text-right">Spent this month</TableHead>
                <TableHead>Last row</TableHead>
                <TableHead className="text-right">To review</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {sums.map((s) => (
                <TableRow key={s.vendor.id}>
                  <TableCell><Link href={`/ecom?tab=aed&vendor=${s.vendor.id}`} className="font-medium underline">{s.vendor.name}</Link></TableCell>
                  <TableCell>{s.vendor.card4 ? `•••• ${s.vendor.card4}` : "—"}</TableCell>
                  <TableCell className="text-right tabular-nums">{s.vendor.commission_pct}%</TableCell>
                  <TableCell className={`text-right tabular-nums ${s.balance < 0 ? "text-red-700" : ""}`}>{aed(s.balance)}</TableCell>
                  <TableCell className="text-right tabular-nums">{s.rate ? pkr(s.balance * s.rate.rate) : "—"}</TableCell>
                  <TableCell className="text-right tabular-nums">{s.rate ? s.rate.rate.toFixed(2) : "—"}</TableCell>
                  <TableCell className="text-right tabular-nums">{aed(s.mtd.aed)}</TableCell>
                  <TableCell>{s.last || "—"}</TableCell>
                  <TableCell className="text-right tabular-nums">{s.open || "—"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : <Notice>No vendors yet.{enter ? " Add the first one below." : " The e-commerce team adds them."}</Notice>}
      {enter ? (
        <details className={`mt-4 ${CARD}`}>
          <summary className="cursor-pointer text-sm font-medium">+ Add vendor</summary>
          <form action={addAedVendorAction} className="mt-3 flex flex-wrap items-end gap-2">
            <input type="hidden" name="back" value={back} />
            <VendorFields />
            <Button type="submit" size="sm">Add vendor</Button>
          </form>
        </details>
      ) : null}
    </>
  );
}

// ---------- one vendor ----------

function VendorView({ s, enter, review, back, from, to, page }: { s: AedVendorSummary; enter: boolean; review: boolean; back: string; from: string; to: string; page: number }) {
  const v = s.vendor;
  const ranged = Boolean(from || to);
  const rate = s.rate?.rate ?? null;
  const lines = slicePage(s.lines, page, 100);
  const csv = `/ecom/aed-export?vendor=${v.id}${from ? `&from=${from}` : ""}${to ? `&to=${to}` : ""}`;
  return (
    <>
      <p className="mt-4 text-sm"><Link href="/ecom?tab=aed" className="underline">← All vendors</Link></p>
      <div className="mt-2 flex flex-wrap items-baseline gap-x-3">
        <h2 className="text-xl font-semibold">{v.name}</h2>
        <span className="text-sm text-muted-foreground">{v.commission_pct}% commission{v.card4 ? ` · card •••• ${v.card4}` : ""}{v.note ? ` · ${v.note}` : ""}</span>
      </div>

      <form method="get" action="/ecom" className="mt-3 flex flex-wrap items-end gap-2">
        <input type="hidden" name="tab" value="aed" />
        <input type="hidden" name="vendor" value={v.id} />
        <label className="grid gap-1 text-xs text-muted-foreground">From<input type="date" name="from" defaultValue={from} className={INPUT} /></label>
        <label className="grid gap-1 text-xs text-muted-foreground">To<input type="date" name="to" defaultValue={to} className={INPUT} /></label>
        <Button type="submit" size="sm">Filter</Button>
        {ranged ? <Link href={`/ecom?tab=aed&vendor=${v.id}`} className="px-2 py-2 text-sm underline">Clear</Link> : null}
        <a href={csv} className={`${BTN} ml-auto`}>Export (Excel CSV)</a>
      </form>

      {enter ? (
        <div className="mt-3 grid gap-2">
          <details className={CARD}>
            <summary className="cursor-pointer text-sm font-medium">+ Add top-up</summary>
            <form action={addAedRowAction} className="mt-3 flex flex-wrap items-end gap-2">
              <input type="hidden" name="back" value={back} /><input type="hidden" name="vendor" value={v.id} />
              <RowFields kind="credit" />
              <label className="flex items-center gap-1 text-xs"><input type="checkbox" name="confirm_double" value="yes" /> save anyway</label>
              <Button type="submit" size="sm">Save top-up</Button>
            </form>
            <p className="mt-2 text-xs text-muted-foreground">With the rupees paid, the top-up sets the vendor&apos;s rate: rupees after {v.commission_pct}% commission ÷ AED credited.</p>
          </details>
          <details className={CARD}>
            <summary className="cursor-pointer text-sm font-medium">+ Spend</summary>
            <form action={addAedRowAction} className="mt-3 flex flex-wrap items-end gap-2">
              <input type="hidden" name="back" value={back} /><input type="hidden" name="vendor" value={v.id} />
              <RowFields kind="debit" />
              <label className="flex items-center gap-1 text-xs"><input type="checkbox" name="confirm_double" value="yes" /> save anyway</label>
              <Button type="submit" size="sm">Save spend</Button>
            </form>
          </details>
          <details className={CARD}>
            <summary className="cursor-pointer text-sm font-medium">Upload statement</summary>
            <p className="mt-2 text-xs text-muted-foreground">The vendor&apos;s card statement saved as CSV, with the headings Date, Description, Debit and Credit (Tracking ID if there is one). Read on this computer; the card number is not sent.</p>
            <div className="mt-2"><AedStatementUpload vendor={v.id} back={back} action={importAedStatementAction} /></div>
          </details>
          <details className={CARD}>
            <summary className="cursor-pointer text-sm font-medium">Adjust rate</summary>
            <form action={setAedRateAction} className="mt-3 flex flex-wrap items-end gap-2">
              <input type="hidden" name="back" value={back} /><input type="hidden" name="vendor" value={v.id} />
              <label className={LABEL}>From<input type="date" name="d" required defaultValue={pktToday()} max={pktToday()} className={INPUT} /></label>
              <label className={LABEL}>Rs per AED<input name="rate" required inputMode="decimal" defaultValue={rate ? String(rate) : ""} className={`${INPUT} w-24`} /></label>
              <Button type="submit" size="sm">Set rate</Button>
            </form>
            <p className="mt-2 text-xs text-muted-foreground">In force from that date until the next top-up with rupees paid, or the next rate set here.</p>
          </details>
          <details className={CARD}>
            <summary className="cursor-pointer text-sm font-medium">Edit vendor</summary>
            <form action={editAedVendorAction} className="mt-3 flex flex-wrap items-end gap-2">
              <input type="hidden" name="back" value={back} /><input type="hidden" name="id" value={v.id} />
              <VendorFields v={v} />
              <Button type="submit" size="sm">Save vendor</Button>
            </form>
          </details>
          <details className={CARD}>
            <summary className="cursor-pointer text-sm font-medium text-red-700">Delete vendor</summary>
            <form action={deleteAedVendorAction} className="mt-3 flex flex-wrap items-center gap-3 text-sm">
              <input type="hidden" name="back" value={back} /><input type="hidden" name="id" value={v.id} />
              <label className="flex items-center gap-1"><input type="checkbox" name="confirm" value="yes" required /> Delete {v.name} and hide its {s.lines.length} rows (kept for finance, marked deleted)</label>
              <Button type="submit" size="sm" variant="outline">Delete vendor</Button>
            </form>
          </details>
        </div>
      ) : null}

      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Tile label="Current balance" value={aed(s.balance)} sub={`≈ ${rate ? pkr(s.balance * rate) : "PKR —"}\n≈ ${usd(toUsd(s.balance))}\nAll dates${v.opening_aed ? `, previous balance ${aed(v.opening_aed)} included` : ""}`} tone={s.balance < 0 ? "red" : "green"} />
        <Tile label={`Total debits${ranged ? " (range)" : ""}`} value={aed(s.debits.aed)} sub={`≈ ${pkr(s.debits.pkr)}\n≈ ${usd(toUsd(s.debits.aed))}\n${s.debits.n} transactions`} tone="red" />
        <Tile label={`Total credits${ranged ? " (range)" : ""}`} value={aed(s.credits.aed)} sub={`≈ ${usd(toUsd(s.credits.aed))}\n${s.credits.n} transactions`} tone="green" />
        <Tile label="Total transactions" value={String(s.debits.n + s.credits.n)} sub={`${s.debits.n} debits · ${s.credits.n} credits`} />
        <Tile label="PKR paid to vendor" value={pkr(s.credits.pkr_paid)} sub={`${s.credits.n_paid} top-ups with rupees${s.credits.n - s.credits.n_paid ? ` · ${s.credits.n - s.credits.n_paid} without (add them on the row)` : ""}`} tone="green" />
        <Tile label="After commission" value={pkr(s.credits.after_comm)} sub={`${v.commission_pct}% commission`} />
        <Tile label="AED rate (latest)" value={rate ? `PKR ${rate.toFixed(2)}` : "—"} sub={s.rate ? `from ${s.rate.d}` : "Add a top-up with rupees paid, or set a rate"} tone="amber" />
        <Tile label={`Spent this month (${s.mtd.month})`} value={aed(s.mtd.aed)} sub={pkr(s.mtd.pkr)} tone="red" />
      </div>

      <h2 className={H2}>Platform spend summary{ranged ? ` · ${from || "start"} to ${to || "today"}` : ""}</h2>
      {s.platforms.length ? (
        <div className="mt-2 overflow-x-auto rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Platform</TableHead>
                <TableHead className="text-right">Transactions</TableHead>
                <TableHead className="text-right">Debit (AED)</TableHead>
                <TableHead className="text-right">PKR (at the rate of the day)</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {s.platforms.map((p) => (
                <TableRow key={p.label}>
                  <TableCell>{p.label}</TableCell>
                  <TableCell className="text-right tabular-nums">{p.n}</TableCell>
                  <TableCell className="text-right tabular-nums text-red-700">{aed(p.aed)}</TableCell>
                  <TableCell className="text-right tabular-nums">{pkr(p.pkr)}</TableCell>
                </TableRow>
              ))}
              <TableRow className="font-medium">
                <TableCell>Total</TableCell>
                <TableCell className="text-right tabular-nums">{s.debits.n}</TableCell>
                <TableCell className="text-right tabular-nums text-red-700">{aed(s.debits.aed)}</TableCell>
                <TableCell className="text-right tabular-nums">{pkr(s.debits.pkr)}</TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </div>
      ) : <Notice>No spends in this range.</Notice>}

      <h2 className={H2}>History</h2>
      {review ? (
        <form id="aed-review" action={reviewAedAction} className="mt-2 flex flex-wrap items-end gap-2 text-sm">
          <input type="hidden" name="back" value={back} />
          <span className="text-muted-foreground">Ticked rows:</span>
          <Button type="submit" name="action" value="review" size="sm">Mark reviewed</Button>
          <Button type="submit" name="action" value="reopen" size="sm" variant="outline">Reopen</Button>
          <input name="question" maxLength={200} placeholder="Question for e-com" className={`${INPUT} w-64`} />
          <Button type="submit" name="action" value="query" size="sm" variant="outline">Send query</Button>
        </form>
      ) : null}
      {s.lines.length ? (
        <div className="mt-2 overflow-x-auto rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10">
          <Table>
            <TableHeader>
              <TableRow>
                {review ? <TableHead /> : null}
                <TableHead>Date</TableHead>
                <TableHead>Description</TableHead>
                <TableHead>Tracking id</TableHead>
                <TableHead className="text-right">Debit</TableHead>
                <TableHead className="text-right">Credit</TableHead>
                <TableHead className="text-right">Balance</TableHead>
                <TableHead className="text-right">≈ USD</TableHead>
                <TableHead className="text-right">≈ PKR</TableHead>
                <TableHead className="text-right">PKR paid</TableHead>
                <TableHead className="text-right">After comm.</TableHead>
                <TableHead className="text-right">Rate</TableHead>
                <TableHead>Status</TableHead>
                {enter ? <TableHead /> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {lines.rows.map((l) => (
                <TableRow key={l.id}>
                  {review ? <TableCell><input type="checkbox" name="id" value={l.id} form="aed-review" aria-label={`Tick ${l.id}`} /></TableCell> : null}
                  <TableCell className="whitespace-nowrap">{l.d}</TableCell>
                  <TableCell>{l.desc}{l.src === "statement" ? <span className="ml-1 text-xs text-muted-foreground">(statement)</span> : null}{l.note ? <div className="text-xs text-muted-foreground">{l.note}</div> : null}</TableCell>
                  <TableCell className="text-xs">{l.ref || "—"}</TableCell>
                  <TableCell className="text-right tabular-nums text-red-700">{l.kind === "debit" ? aed(l.aed) : "—"}</TableCell>
                  <TableCell className="text-right tabular-nums text-emerald-700">{l.kind === "credit" ? aed(l.aed) : "—"}</TableCell>
                  <TableCell className="text-right tabular-nums">{aed(l.balance)}</TableCell>
                  <TableCell className={`text-right tabular-nums ${l.kind === "debit" ? "text-red-700" : "text-emerald-700"}`}>{l.kind === "debit" ? "-" : ""}{usd(l.usd)}</TableCell>
                  <TableCell className={`text-right tabular-nums ${l.kind === "debit" ? "text-red-700" : "text-emerald-700"}`}>{l.pkr_value == null ? "—" : `${l.kind === "debit" ? "-" : ""}${pkr(l.pkr_value)}`}</TableCell>
                  <TableCell className="text-right tabular-nums">{l.pkr ? pkr(l.pkr) : "—"}</TableCell>
                  <TableCell className="text-right tabular-nums">{l.after_comm != null ? pkr(l.after_comm) : "—"}</TableCell>
                  <TableCell className="text-right tabular-nums">{l.rate != null ? l.rate.toFixed(2) : "—"}</TableCell>
                  <TableCell className="text-xs">{rowStatus(l)}</TableCell>
                  {enter ? (
                    <TableCell>
                      {l.reviewed_at ? null : (
                        <details>
                          <summary className="cursor-pointer text-xs underline">Edit</summary>
                          <form action={editAedRowAction} className="mt-2 flex w-[36rem] flex-wrap items-end gap-2">
                            <input type="hidden" name="back" value={back} /><input type="hidden" name="id" value={l.id} />
                            <RowFields r={l} kind={l.kind} />
                            <Button type="submit" size="sm">Save</Button>
                          </form>
                          <form action={deleteAedRowAction} className="mt-2">
                            <input type="hidden" name="back" value={back} /><input type="hidden" name="id" value={l.id} />
                            <Button type="submit" size="sm" variant="outline">Delete row</Button>
                          </form>
                        </details>
                      )}
                    </TableCell>
                  ) : null}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : <Notice>No rows in this range.</Notice>}
      <Pager {...lines} href={(n) => pageHref("/ecom", { tab: "aed", vendor: v.id, from, to }, n)} />
      <p className="mt-4 text-xs text-muted-foreground">USD is AED ÷ 3.6725 (the dirham&apos;s peg). PKR is AED × the vendor&apos;s rate on the row&apos;s date. Only the last 4 digits of the card are kept.</p>
    </>
  );
}

export async function AedTab({ email, vendor, from, to, page, error, done }: { email: string; vendor?: string; from?: string; to?: string; page?: string; error?: string; done?: string }) {
  if (!canSeeCardBalances(email)) {
    return <Notice>AED card vendors are for finance and the e-commerce team. This login has neither. Ask an admin if you need them.</Notice>;
  }
  const f = from && ISO_DATE_STRICT_RE.test(from) ? from : "";
  const t = to && ISO_DATE_STRICT_RE.test(to) ? to : "";
  const enter = canEnterCard(email);
  const review = canReviewCard(email);
  let doc;
  try {
    doc = (await readAed()).doc;
  } catch {
    return <Notice>The AED card ledger could not be read just now. Reload the page in a minute.</Notice>;
  }
  const today = pktToday();
  const vendors = liveVendors(doc);
  const chosen = vendor ? vendors.find((v) => v.id === vendor) : undefined;
  const back = `/ecom?tab=aed${chosen ? `&vendor=${chosen.id}` : ""}${f ? `&from=${f}` : ""}${t ? `&to=${t}` : ""}`;
  return (
    <>
      <Message error={error} done={done} />
      {!enter && !review ? null : (
        <p className="mt-4 text-sm text-muted-foreground">
          {enter ? "The e-commerce team enters vendors, top-ups, spends and statements here; finance reviews them." : "Finance reviews the rows the e-commerce team enters."}
          {canOpen(email, "finance") ? " The dollar card stays on Card Balances." : ""}
        </p>
      )}
      {vendor && !chosen ? <Notice>That vendor is not there any more. <Link href="/ecom?tab=aed" className="underline">All vendors</Link></Notice> : null}
      {chosen ? (
        <VendorView s={vendorSummary(doc, chosen, f, t, today)} enter={enter} review={review} back={back} from={f} to={t} page={readPage(page)} />
      ) : (
        <Overview sums={vendors.map((v) => vendorSummary(doc, v, "", "", today))} enter={enter} back={back} />
      )}
    </>
  );
}
