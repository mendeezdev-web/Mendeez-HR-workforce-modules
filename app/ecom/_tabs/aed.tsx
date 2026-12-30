import { Info } from "@/components/info";
import { CARD_ENTRIES_PANEL_LABEL as LABEL, ISO_DATE_STRICT_RE } from "@/lib/constants";
import type { AedLine, AedRow, AedVendor, AedVendorSummary } from "@/lib/types";
import Link from "next/link";
import { Disclosure } from "@/components/disclosure";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "cn";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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

const r2 = (x: number) => Math.round(x * 100) / 100;
const aed = (n: number) => `AED ${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const usd = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const pkr = (n: number | null | undefined) => (n == null ? "—" : `PKR ${Math.round(n).toLocaleString("en-PK")}`);
const H2 = "mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground";
const FIELD_LABEL = `${LABEL} justify-items-start leading-normal font-normal`;
const FIELD = "h-9 w-auto bg-card text-foreground";
const TICK_LABEL = "gap-1 text-xs leading-normal font-normal";

function Tile({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "red" | "green" | "amber" }) {
  const color = tone === "red" ? "text-red-700" : tone === "green" ? "text-emerald-700" : tone === "amber" ? "text-amber-700" : "";
  return (
    // overflow-visible: in the five-across row a long figure must spill, never be cut off
    <Card className="overflow-visible">
      <CardContent>
        <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
        <p className={`mt-1 text-2xl font-semibold tabular-nums ${color}`}>{value}</p>
        {sub ? <p className="mt-1 whitespace-pre-line text-xs text-muted-foreground">{sub}</p> : null}
      </CardContent>
    </Card>
  );
}

function Message({ error, done }: { error?: string; done?: string }) {
  if (error) {
    return (
      <Alert variant="error" className="mt-4">
        <AlertDescription className="text-inherit">{error}</AlertDescription>
      </Alert>
    );
  }
  if (done) {
    return (
      <Alert variant="success" className="mt-4">
        <AlertDescription className="text-inherit">{done}</AlertDescription>
      </Alert>
    );
  }
  return null;
}

function VendorFields({ v }: { v?: AedVendor }) {
  return (
    <>
      <Label className={FIELD_LABEL}>Vendor name<Input name="name" required maxLength={60} defaultValue={v?.name ?? ""} className={`${FIELD} w-52`} /></Label>
      <Label className={FIELD_LABEL}>Commission %<Input name="commission" inputMode="decimal" defaultValue={v ? String(v.commission_pct) : "0"} className={`${FIELD} w-20`} /></Label>
      <Label className={FIELD_LABEL}>Card (last 4 digits)<Input name="card" inputMode="numeric" maxLength={19} defaultValue={v?.card4 ?? ""} placeholder="e.g. 5308" className={`${FIELD} w-28`} /></Label>
      <Label className={FIELD_LABEL}>Previous balance (AED)<Input name="opening" inputMode="decimal" defaultValue={v ? String(v.opening_aed) : ""} placeholder="0" className={`${FIELD} w-32`} /></Label>
      <Label className={FIELD_LABEL}>Note<Input name="note" maxLength={200} defaultValue={v?.note ?? ""} placeholder="optional" className={`${FIELD} w-56`} /></Label>
    </>
  );
}

function RowFields({ r, kind }: { r?: AedRow; kind: "credit" | "debit" }) {
  return (
    <>
      <input type="hidden" name="kind" value={kind} />
      <Label className={FIELD_LABEL}>Date<Input type="date" name="d" required defaultValue={r?.d ?? pktToday()} max={pktToday()} className={FIELD} /></Label>
      <Label className={FIELD_LABEL}>{kind === "debit" ? "Spent on" : "Description"}<Input name="desc" required={kind === "debit"} maxLength={80} defaultValue={r?.desc ?? (kind === "credit" ? "Bank Transfer" : "")} placeholder={kind === "debit" ? "e.g. Facebook ads" : ""} className={`${FIELD} w-48`} /></Label>
      <Label className={FIELD_LABEL}>{kind === "debit" ? "AED spent" : "AED credited"}<Input name="aed" required inputMode="decimal" defaultValue={r ? String(r.aed) : ""} placeholder="0.00" className={`${FIELD} w-28`} /></Label>
      {kind === "credit" ? (
        <Label className={FIELD_LABEL}>Rupees paid (with commission)<Input name="pkr" inputMode="numeric" defaultValue={r?.pkr != null ? String(r.pkr) : ""} placeholder="e.g. 500000" className={`${FIELD} w-36`} /></Label>
      ) : null}
      <Label className={FIELD_LABEL}>Tracking id<Input name="ref" maxLength={40} defaultValue={r?.ref ?? ""} placeholder="optional" className={`${FIELD} w-32`} /></Label>
      <Label className={FIELD_LABEL}>Note<Input name="note" maxLength={200} defaultValue={r?.note ?? ""} placeholder="optional" className={`${FIELD} w-48`} /></Label>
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
  const totalPkr = sums.reduce((a, s) => (a == null || (!s.rate && s.balance) ? null : a + s.balance * (s.rate?.rate ?? 0)), 0 as number | null);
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
        <Card className="mt-2 py-0">
          <CardContent className="px-0">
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
          </CardContent>
        </Card>
      ) : <Notice>No vendors yet.{enter ? " Add the first one below." : " The e-commerce team adds them."}</Notice>}
      {enter ? (
        <Card className="mt-4 py-1.5">
          <CardContent>
            <Disclosure summary="+ Add vendor" contentClassName="px-1">
              <form action={addAedVendorAction} className="mt-0.5 flex flex-wrap items-end gap-2">
                <input type="hidden" name="back" value={back} />
                <VendorFields />
                <Button type="submit" size="sm">Add vendor</Button>
              </form>
            </Disclosure>
          </CardContent>
        </Card>
      ) : null}
    </>
  );
}

// ---------- one vendor ----------

const PANELS = [
  { key: "topup", label: "+ Add Top-up", tone: "bg-amber-400 text-black hover:bg-amber-300 hover:text-black dark:bg-amber-400 dark:hover:bg-amber-300" },
  { key: "spend", label: "+ Spend", tone: "" },
  { key: "upload", label: "⬆ Upload Statement", tone: "" },
  { key: "edit", label: "✎ Edit Vendor", tone: "" },
] as const;

function VendorView({ s, enter, review, back, from, to, page, panel, bal, q }: { s: AedVendorSummary; enter: boolean; review: boolean; back: string; from: string; to: string; page: number; panel: string; bal: string; q: string }) {
  const v = s.vendor;
  const ranged = Boolean(from || to);
  const rate = s.rate?.rate ?? null;
  const atRate = (n: number) => (rate == null ? null : n * rate); // summary figures: AED at the latest rate, as the old page did
  const search = q.trim().toLowerCase();
  const found = search ? s.lines.filter((l) => `${l.desc} ${l.ref} ${l.note}`.toLowerCase().includes(search)) : s.lines;
  const lines = slicePage(found, page, 100);
  const keep = { tab: "aed", vendor: v.id, from: from || undefined, to: to || undefined, bal: bal || undefined, q: q || undefined };
  const link = (extra: Record<string, string | undefined>) => pageHref("/ecom", { ...keep, ...extra }, 1);
  const csv = `/ecom/aed-export?vendor=${v.id}${from ? `&from=${from}` : ""}${to ? `&to=${to}` : ""}`;
  const net = r2(s.balance - v.opening_aed);
  const shown = bal === "prev" ? s.balance : bal === "mtd" ? s.mtd.net : net;
  const balNote = bal === "prev" ? `Net movement + previous balance ${aed(v.opening_aed)}` : bal === "mtd" ? `Net movement · ${s.mtd.month}` : "Net movement · start → today";
  const back2 = `${back}${bal ? `&bal=${bal}` : ""}`;
  const open = (key: string) => (panel === key ? link({ panel: undefined }) : link({ panel: key }));

  return (
    <>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Link href="/ecom?tab=aed" className={buttonVariants({ variant: "outline" })}>← Back</Link>
        <div>
          <h2 className="text-xl font-semibold uppercase">{v.name}</h2>
          <p className="text-xs text-muted-foreground">{v.commission_pct}% commission{v.card4 ? ` · Card •••• ${v.card4}` : ""}{v.note ? ` · ${v.note}` : ""}</p>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <form method="get" action="/ecom" className="flex flex-wrap items-center gap-2">
          <input type="hidden" name="tab" value="aed" />
          <input type="hidden" name="vendor" value={v.id} />
          {bal ? <input type="hidden" name="bal" value={bal} /> : null}
          <Input type="date" name="from" defaultValue={from} aria-label="From date" className={FIELD} />
          <span className="text-xs text-muted-foreground">to</span>
          <Input type="date" name="to" defaultValue={to} aria-label="To date" className={FIELD} />
          <Button type="submit" variant="outline" className="bg-amber-100 text-amber-900 hover:text-amber-900 dark:bg-amber-100">Filter</Button>
          <Link href={pageHref("/ecom", { tab: "aed", vendor: v.id, bal: bal || undefined }, 1)} className={cn(buttonVariants({ variant: "outline" }), "text-muted-foreground")}>Clear</Link>
        </form>
        {enter ? PANELS.map((p) => <Link key={p.key} href={open(p.key)} className={cn(buttonVariants({ variant: "outline" }), `${p.tone} ${panel === p.key ? "ring-2 ring-foreground/40" : ""}`)}>{p.label}</Link>) : null}
        <a href={csv} className={cn(buttonVariants({ variant: "outline" }), "text-amber-800 hover:text-amber-800")}>📊 Export Excel</a>
        {enter ? <Link href={open("rate")} className={cn(buttonVariants({ variant: "outline" }), `text-amber-800 hover:text-amber-800 ${panel === "rate" ? "ring-2 ring-foreground/40" : ""}`)}>📈 Adjust Rate</Link> : null}
        {enter ? <Link href={open("delete")} className={cn(buttonVariants({ variant: "outline" }), `text-red-700 hover:text-red-700 ${panel === "delete" ? "ring-2 ring-red-300" : ""}`)}>Delete Vendor</Link> : null}
      </div>

      {enter && panel === "topup" ? (
        <Card className="mt-3">
          <CardContent>
            <p className="text-sm font-medium">Add Top-up</p>
            <form action={addAedRowAction} className="mt-3 flex flex-wrap items-end gap-2">
              <input type="hidden" name="back" value={back2} /><input type="hidden" name="vendor" value={v.id} />
              <RowFields kind="credit" />
              <Label className={TICK_LABEL}><Checkbox name="confirm_double" value="yes" /> save anyway</Label>
              <Button type="submit" size="sm">Save top-up</Button>
            </form>
            <p className="mt-2 text-xs text-muted-foreground">With the rupees paid, the top-up sets the vendor&apos;s rate: rupees after {v.commission_pct}% commission ÷ AED credited.</p>
          </CardContent>
        </Card>
      ) : null}
      {enter && panel === "spend" ? (
        <Card className="mt-3">
          <CardContent>
            <p className="text-sm font-medium">Spend</p>
            <form action={addAedRowAction} className="mt-3 flex flex-wrap items-end gap-2">
              <input type="hidden" name="back" value={back2} /><input type="hidden" name="vendor" value={v.id} />
              <RowFields kind="debit" />
              <Label className={TICK_LABEL}><Checkbox name="confirm_double" value="yes" /> save anyway</Label>
              <Button type="submit" size="sm">Save spend</Button>
            </form>
          </CardContent>
        </Card>
      ) : null}
      {enter && panel === "upload" ? (
        <Card className="mt-3">
          <CardContent>
            <p className="text-sm font-medium">Upload Statement</p>
            <p className="mt-1 text-xs text-muted-foreground"><Info label="How this works">The vendor&apos;s card statement saved as CSV, with the headings Date, Description, Debit and Credit (Tracking ID and Card # if there). Read on this computer; only the last 4 digits of a card are kept.</Info></p>
            <div className="mt-2"><AedStatementUpload vendor={v.id} back={back2} action={importAedStatementAction} /></div>
          </CardContent>
        </Card>
      ) : null}
      {enter && panel === "edit" ? (
        <Card className="mt-3">
          <CardContent>
            <p className="text-sm font-medium">Edit Vendor</p>
            <form action={editAedVendorAction} className="mt-3 flex flex-wrap items-end gap-2">
              <input type="hidden" name="back" value={back2} /><input type="hidden" name="id" value={v.id} />
              <VendorFields v={v} />
              <Button type="submit" size="sm">Save vendor</Button>
            </form>
          </CardContent>
        </Card>
      ) : null}
      {enter && panel === "rate" ? (
        <Card className="mt-3">
          <CardContent>
            <p className="text-sm font-medium">Adjust Rate</p>
            <form action={setAedRateAction} className="mt-3 flex flex-wrap items-end gap-2">
              <input type="hidden" name="back" value={back2} /><input type="hidden" name="vendor" value={v.id} />
              <Label className={FIELD_LABEL}>From<Input type="date" name="d" required defaultValue={pktToday()} max={pktToday()} className={FIELD} /></Label>
              <Label className={FIELD_LABEL}>PKR per AED<Input name="rate" required inputMode="decimal" defaultValue={rate ? String(rate) : ""} className={`${FIELD} w-24`} /></Label>
              <Button type="submit" size="sm">Set rate</Button>
            </form>
            <p className="mt-2 text-xs text-muted-foreground"><Info label="How this works">In force from that date until the next top-up with rupees paid, or the next rate set here.</Info></p>
          </CardContent>
        </Card>
      ) : null}
      {enter && panel === "delete" ? (
        <Card className="mt-3">
          <CardContent>
            <form action={deleteAedVendorAction} className="flex flex-wrap items-center gap-3 text-sm">
              <input type="hidden" name="back" value={back} /><input type="hidden" name="id" value={v.id} />
              <Label className="gap-1 leading-normal font-normal"><Checkbox name="confirm" value="yes" required /> Delete {v.name} and hide its rows (kept for finance, marked deleted)</Label>
              <Button type="submit" size="sm" variant="outline">Delete Vendor</Button>
            </form>
          </CardContent>
        </Card>
      ) : null}

      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        <Card className="overflow-visible border-t-4 border-amber-400">
          <CardContent>
            <div className="flex items-start justify-between gap-2">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Current Balance</p>
              <div className="flex gap-1">
                <Link href={link({ bal: bal === "prev" ? undefined : "prev" })} className={cn(buttonVariants({ variant: "outline", size: "xs" }), `h-5 px-1.5 text-[10px] ${bal === "prev" ? "bg-amber-100 text-amber-900 hover:text-amber-900 dark:bg-amber-100" : ""}`)}>+ Prev Bal</Link>
                <Link href={link({ bal: bal === "mtd" ? undefined : "mtd" })} className={cn(buttonVariants({ variant: "outline", size: "xs" }), `h-5 px-1.5 text-[10px] ${bal === "mtd" ? "bg-amber-100 text-amber-900 hover:text-amber-900 dark:bg-amber-100" : ""}`)}>MTD</Link>
              </div>
            </div>
            <p className={`mt-1 text-2xl font-semibold tabular-nums ${shown < 0 ? "text-red-700" : "text-emerald-700"}`}>{aed(shown)}</p>
            <p className="mt-1 whitespace-pre-line text-xs text-muted-foreground">{`≈ ${pkr(atRate(shown))}\n≈ ${usd(toUsd(shown))}\n${balNote}`}</p>
          </CardContent>
        </Card>
        <Tile label="Total Debits" value={aed(s.debits.aed)} sub={`≈ ${pkr(atRate(s.debits.aed))}\n≈ ${usd(toUsd(s.debits.aed))}\n${s.debits.n} transactions${ranged ? " in range" : ""}`} tone="red" />
        <Tile label="Total Credits" value={aed(s.credits.aed)} sub={`≈ ${pkr(atRate(s.credits.aed))}\n≈ ${usd(toUsd(s.credits.aed))}\n${s.credits.n} transactions${ranged ? " in range" : ""}`} tone="green" />
        <Tile label="Total Transactions" value={String(s.debits.n + s.credits.n)} sub={`${s.debits.n} debits · ${s.credits.n} credits`} />
        <Tile label="PKR Received" value={pkr(s.credits.pkr_paid)} sub={`${s.credits.n_paid} entries`} tone="green" />
        <Tile label="After Commission" value={pkr(s.credits.after_comm)} sub={`${s.credits.n_paid} entries · ${v.commission_pct}% commission`} />
        <Tile label="AED Rate (Latest)" value={rate ? `PKR ${rate.toFixed(2)}` : "—"} sub={s.rate ? s.rate.d : "Add a top-up with rupees paid, or adjust the rate"} tone="amber" />
        <Tile label="MTD Spend" value={aed(s.mtd.aed)} sub={pkr(atRate(s.mtd.aed))} tone="red" />
      </div>

      <div className="mt-8 flex items-baseline justify-between gap-2">
        <h2 className="text-sm font-medium">Platform Spend Summary{ranged ? ` · ${from || "start"} to ${to || "today"}` : ""}</h2>
        <span className="text-xs text-muted-foreground">AED rate: {rate ? rate.toFixed(2) : "—"}</span>
      </div>
      {s.platforms.length ? (
        <Card className="mt-2 py-0">
          <CardContent className="px-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Platform</TableHead>
                  <TableHead className="text-right">Transactions</TableHead>
                  <TableHead className="text-right">Debit (AED)</TableHead>
                  <TableHead className="text-right">PKR (@ Rate)</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {s.platforms.map((p) => (
                  <TableRow key={p.label}>
                    <TableCell>{p.label}</TableCell>
                    <TableCell className="text-right tabular-nums">{p.n}</TableCell>
                    <TableCell className="text-right tabular-nums text-red-700">{aed(p.aed)}</TableCell>
                    <TableCell className="text-right tabular-nums text-emerald-700">{pkr(atRate(p.aed))}</TableCell>
                  </TableRow>
                ))}
                <TableRow className="font-semibold">
                  <TableCell className="text-amber-700">Total</TableCell>
                  <TableCell className="text-right tabular-nums text-amber-700">{s.debits.n}</TableCell>
                  <TableCell className="text-right tabular-nums text-red-700">{aed(s.debits.aed)}</TableCell>
                  <TableCell className="text-right tabular-nums text-emerald-700">{pkr(atRate(s.debits.aed))}</TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      ) : <Notice>No spends in this range.</Notice>}

      <div className="mt-8 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-medium">Top-up History</h2>
        <form method="get" action="/ecom" className="flex items-center gap-2">
          <input type="hidden" name="tab" value="aed" /><input type="hidden" name="vendor" value={v.id} />
          {from ? <input type="hidden" name="from" value={from} /> : null}
          {to ? <input type="hidden" name="to" value={to} /> : null}
          {bal ? <input type="hidden" name="bal" value={bal} /> : null}
          <Input name="q" defaultValue={q} placeholder="Search description…" className={`${FIELD} w-56`} />
          <span className="text-xs text-muted-foreground">{found.length} rows</span>
        </form>
      </div>
      {review ? (
        <form id="aed-review" action={reviewAedAction} className="mt-2 flex flex-wrap items-end gap-2 text-sm">
          <input type="hidden" name="back" value={back2} />
          <span className="text-muted-foreground">Finance, ticked rows:</span>
          <Button type="submit" name="action" value="review" size="sm">Mark reviewed</Button>
          <Button type="submit" name="action" value="reopen" size="sm" variant="outline">Reopen</Button>
          <Input name="question" maxLength={200} placeholder="Question for e-com" className={`${FIELD} w-64`} />
          <Button type="submit" name="action" value="query" size="sm" variant="outline">Send query</Button>
        </form>
      ) : null}
      {found.length ? (
        <Card className="mt-2 py-0">
          <CardContent className="px-0">
            <Table>
              <TableHeader>
                <TableRow>
                  {review ? <TableHead /> : null}
                  <TableHead>Date</TableHead>
                  <TableHead>Description</TableHead>
                  <TableHead>Tracking ID</TableHead>
                  <TableHead>Card #</TableHead>
                  <TableHead className="text-right">Debit</TableHead>
                  <TableHead className="text-right">Credit</TableHead>
                  <TableHead className="text-right">Balance</TableHead>
                  <TableHead className="text-right">≈ USD</TableHead>
                  <TableHead className="text-right">≈ PKR</TableHead>
                  <TableHead className="text-right">PKR Received</TableHead>
                  <TableHead className="text-right">After Comm.</TableHead>
                  <TableHead className="text-right">Rate</TableHead>
                  <TableHead>Status</TableHead>
                  {enter ? <TableHead /> : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {lines.rows.map((l) => (
                  <TableRow key={l.id}>
                    {review ? <TableCell><Checkbox name="id" value={l.id} form="aed-review" aria-label={`Tick ${l.id}`} /></TableCell> : null}
                    <TableCell className="whitespace-nowrap">{l.d}</TableCell>
                    <TableCell>{l.desc}{l.src === "statement" ? <span className="ml-1 text-xs text-muted-foreground">(statement)</span> : null}{l.note ? <div className="text-xs text-muted-foreground">{l.note}</div> : null}</TableCell>
                    <TableCell className="text-xs">{l.ref || "—"}</TableCell>
                    <TableCell className="whitespace-nowrap text-xs">{l.card4 || v.card4 ? `•••• ${l.card4 || v.card4}` : "—"}</TableCell>
                    <TableCell className="text-right tabular-nums text-red-700">{l.kind === "debit" ? aed(l.aed) : "—"}</TableCell>
                    <TableCell className="text-right tabular-nums text-emerald-700">{l.kind === "credit" ? aed(l.aed) : "—"}</TableCell>
                    <TableCell className="text-right font-medium tabular-nums">{aed(l.balance)}</TableCell>
                    <TableCell className={`text-right tabular-nums ${l.kind === "debit" ? "text-red-700" : "text-emerald-700"}`}>{l.kind === "debit" ? "-" : ""}{usd(l.usd)}</TableCell>
                    <TableCell className={`text-right tabular-nums ${l.kind === "debit" ? "text-red-700" : "text-emerald-700"}`}>{l.pkr_value == null ? "—" : `${l.kind === "debit" ? "-" : ""}${pkr(l.pkr_value)}`}</TableCell>
                    <TableCell className="text-right tabular-nums text-emerald-700">{l.pkr ? pkr(l.pkr) : "—"}</TableCell>
                    <TableCell className="text-right tabular-nums text-violet-700">{l.after_comm != null ? pkr(l.after_comm) : "—"}</TableCell>
                    <TableCell className="text-right tabular-nums text-amber-700">{l.rate != null ? `PKR ${l.rate.toFixed(2)}` : "—"}</TableCell>
                    <TableCell className="text-xs">{rowStatus(l)}</TableCell>
                    {enter ? (
                      <TableCell>
                        {l.reviewed_at ? null : (
                          <Disclosure summary="Edit" triggerClassName="flex-none justify-start gap-1 py-0 text-xs font-normal underline" contentClassName="px-1 pb-1">
                            <form action={editAedRowAction} className="mt-2 flex w-[36rem] flex-wrap items-end gap-2">
                              <input type="hidden" name="back" value={back2} /><input type="hidden" name="id" value={l.id} />
                              <RowFields r={l} kind={l.kind} />
                              <Button type="submit" size="sm">Save</Button>
                            </form>
                            <form action={deleteAedRowAction} className="mt-2">
                              <input type="hidden" name="back" value={back2} /><input type="hidden" name="id" value={l.id} />
                              <Button type="submit" size="sm" variant="outline">Delete row</Button>
                            </form>
                          </Disclosure>
                        )}
                      </TableCell>
                    ) : null}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      ) : <Notice>{search ? "No rows match that search." : "No rows in this range."}</Notice>}
      <Pager {...lines} href={(n) => pageHref("/ecom", keep, n)} />
      <p className="mt-4 text-xs text-muted-foreground"><Info label="How this works">USD is AED ÷ 3.6725 (the dirham&apos;s peg). In the summary cards and the platform table, PKR is AED × the latest rate; on each history row it is AED × the rate on that row&apos;s date. Only the last 4 digits of a card are kept.</Info></p>
    </>
  );
}

export async function AedTab({ email, vendor, from, to, page, error, done, panel, bal, q }: { email: string; vendor?: string; from?: string; to?: string; page?: string; error?: string; done?: string; panel?: string; bal?: string; q?: string }) {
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
        <VendorView s={vendorSummary(doc, chosen, f, t, today)} enter={enter} review={review} back={back} from={f} to={t} page={readPage(page)} panel={panel || ""} bal={bal === "prev" || bal === "mtd" ? bal : ""} q={String(q || "").slice(0, 60)} />
      ) : (
        <Overview sums={vendors.map((v) => vendorSummary(doc, v, "", "", today))} enter={enter} back={back} />
      )}
    </>
  );
}
