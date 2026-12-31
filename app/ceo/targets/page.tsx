import { BOARD_GAP_PCT, BOARD_PLAN_KEY, BOARD_PLAN_PAGE, BOARD_SPLIT, CEO_TARGETS_PAGE, CONFIG, ONLINE_LINE, TARGETS_ERRORS } from "@/lib/constants";
import type { BoardPlan, CeoDecision, LiveProjection, ProjectionLog, SuggestionDoc, TargetProposal, TargetsDoc } from "@/lib/types";
import Link from "next/link";
import { Shell } from "@/components/shell";
import { CeoTabs } from "../_tabs";
import { LinkTabs } from "@/components/link-tabs";
import { ReadMore } from "@/components/read-more";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { requireModule } from "@/lib/access";
import { isCeoApprover } from "@/lib/powers";
import { approvePlan, approveSetMonth, decideProposal, withdrawPlan } from "@/lib/actions/ceo-targets";
import { pakistanNow } from "@/lib/cron/promote-month";
import { monthTargetsWindow } from "@/lib/month-targets";
import { proposalPrint } from "@/lib/projection/plan";
import { readAppConfig, readAppConfigRow } from "@/lib/live/app-config";
import { fmtM, monthLabel } from "@/lib/projection/engine";
import { getLiveProjection } from "@/lib/live/projection-live";
import { getTargetProgress } from "@/lib/live/target-progress";
import { targetReview } from "@/lib/projection/board";

export const dynamic = "force-dynamic";

const num = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });
const rs = (n: number | null | undefined) => (n == null ? "—" : num.format(Math.round(n)));
const pct = (n: number) => `${n > 0 ? "+" : ""}${Math.round(n)}%`;

function errorText(code: string | undefined): string {
  if (!code) return "";
  if (code.startsWith("store:")) return `Shop ${code.slice(6)} is not in the store list. Nothing was saved.`;
  if (code.startsWith("amount:")) return `The target for shop ${code.slice(7)} must be a whole number of rupees above zero. Nothing was saved.`;
  return TARGETS_ERRORS[code] ?? "";
}

export default async function CeoTargetsPage({ searchParams }: { searchParams: Promise<{ month?: string; e?: string; ok?: string; w?: string; no?: string }> }) {
  const email = await requireModule("ceo");
  const canApprove = isCeoApprover(email);
  const q = await searchParams;
  let projection: LiveProjection | null = null;
  try {
    projection = await getLiveProjection();
  } catch {
    projection = null;
  }
  const targets = await readAppConfigRow<{ months?: Record<string, { status?: string; approved?: boolean; approved_by?: string; set_by?: string; set_at?: string; source?: string; approval_withdrawn?: { approved_by?: string | null }; retail?: { total?: number }; ecom?: { target?: number } }>; proposed?: Record<string, TargetProposal>; store_map?: Record<string, string> }>("targets");
  const proposals = Object.entries(targets?.value.proposed ?? {}).sort(([a], [b]) => a.localeCompare(b));
  // Months somebody set without being an approver, before such numbers became proposals: this month and the next two.
  const window = monthTargetsWindow(pakistanNow(new Date()).month);
  const waiting = window
    .map((m) => ({ month: m, row: targets?.value.months?.[m] }))
    .filter((w) => w.row && !w.row.approved && w.row.set_by);
  // The log also holds the older target approvals (kind 'target', no tier), so the type is wider than CeoDecision.
  const decisions = await readAppConfigRow<{ decisions?: (Partial<CeoDecision> & { id: string; kind: string; period: string; subject?: string; by: string; at: string; superseded_at?: string; withdrawn_at?: string })[] }>("ceo_decisions");

  const proposal = projection?.value.proposal ?? null;
  // The month looked at: the one picked, else this month while it is not approved, else next month. Targets are typed
  // here for the projection's month only.
  const month = q.month && window.includes(q.month) ? q.month : targets?.value.months?.[window[0]]?.approved ? window[1] : window[0];
  const typing = canApprove && proposal?.month === month ? proposal : null;
  const [log, progress, board] = await Promise.all([
    readAppConfig<ProjectionLog>("projection_log"),
    getTargetProgress().catch(() => null),
    readAppConfigRow<BoardPlan>(BOARD_PLAN_KEY).catch(() => "unread" as const),
  ]);
  const total = board === "unread" ? null : board?.value.months?.[month]?.total ?? null;
  const review = targetReview({
    month,
    storeMap: targets?.value.store_map ?? {},
    projection: (projection?.value as unknown as SuggestionDoc | undefined) ?? null,
    frozen: log?.snapshots?.[month] ?? null,
    total,
    targets: (targets?.value as unknown as TargetsDoc | undefined) ?? null,
    progress,
  });
  const sum = (pick: (r: (typeof review.rows)[number]) => number | null) => (review.rows.some((r) => pick(r) != null) ? review.rows.reduce((a, r) => a + (pick(r) ?? 0), 0) : null);
  const names = (codes: string[]) => codes.map((code) => review.rows.find((r) => r.code === code)?.name ?? code).join(", ");
  const recent = (decisions?.value.decisions ?? []).filter((d) => !d.superseded_at).slice(-8).reverse();
  const flag = q.ok
    ? `Approved ${monthLabel(q.ok)}. The managers see it on their targets now.`
    : q.no
      ? `Turned down: the proposal for ${monthLabel(q.no)} is removed. No target changed.`
    : q.w
      ? `Withdrawn: ${monthLabel(q.w)} is marked withdrawn in the log. The month's targets were not changed.`
      : errorText(q.e);
  const alreadyMonth = targets?.value.months?.[month];

  const reviewTable = (
    <Card className="py-0">
      <CardContent className="px-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Shop</TableHead>
              <TableHead className="text-right">Company share</TableHead>
              <TableHead className="text-right">Suggestion</TableHead>
              <TableHead className="text-right">{review.lastMonth ? `${monthLabel(review.lastMonth)} target` : "Last target"}</TableHead>
              <TableHead className="text-right">{progress ? `Sold in ${monthLabel(progress.month)}` : "Sold so far"}</TableHead>
              <TableHead className="text-right">Proposed</TableHead>
              <TableHead className="text-right">Approved</TableHead>
              <TableHead className="text-right">Stock</TableHead>
              {typing ? <TableHead>Target (PKR)</TableHead> : null}
              <TableHead>Why</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {review.rows.map((r) => {
              const online = r.code === ONLINE_LINE;
              const rec = online ? typing?.tiers.rec.ecom : typing?.tiers.rec.stores[r.code];
              return (
                <TableRow key={r.code} className="align-top">
                  <TableCell className="font-medium">{r.name}</TableCell>
                  <TableCell className="text-right">
                    {rs(r.share)}
                    {r.gap != null ? <p className={`text-xs ${Math.abs(r.gap) > BOARD_GAP_PCT ? "text-amber-700 dark:text-amber-400" : "text-muted-foreground"}`}>{pct(r.gap)} on the suggestion</p> : null}
                  </TableCell>
                  <TableCell className="text-right">
                    <span className="font-medium">{r.rec == null ? "missing" : rs(r.rec)}</span>
                    {r.low != null && r.high != null ? <p className="text-xs text-muted-foreground">{fmtM(r.low)} to {fmtM(r.high)}</p> : null}
                  </TableCell>
                  <TableCell className="text-right">{rs(r.last)}</TableCell>
                  <TableCell className="text-right">
                    {rs(r.sold)}
                    {r.soldPct != null ? <p className="text-xs text-muted-foreground">{Math.floor(r.soldPct)}% of target</p> : null}
                  </TableCell>
                  <TableCell className="text-right">{r.proposed == null ? <span className="text-muted-foreground">none</span> : rs(r.proposed)}</TableCell>
                  <TableCell className="text-right">{r.approved == null ? <span className="text-muted-foreground">not yet</span> : rs(r.approved)}</TableCell>
                  <TableCell className="text-right">{r.cover == null ? <span className="text-muted-foreground">not known</span> : `${r.cover.toFixed(1)} months`}</TableCell>
                  {typing ? (
                    <TableCell>
                      {online && rec == null ? null : (
                        <Input name={online ? "ecom" : `store.${r.code}`} inputMode="numeric" defaultValue={rec == null ? "" : String(Math.round(rec))} aria-label={`Target for ${r.name}`} className="w-36" required={!online} />
                      )}
                    </TableCell>
                  ) : null}
                  <TableCell className="min-w-72 whitespace-normal">
                    {r.flags.length ? <div className="mb-1 flex flex-wrap gap-1">{r.flags.map((f) => <Badge key={f} className="h-auto rounded bg-amber-100 px-1.5 font-normal whitespace-normal text-amber-900">{f}</Badge>)}</div> : null}
                    <p className="text-xs text-muted-foreground">{r.why}</p>
                  </TableCell>
                </TableRow>
              );
            })}
            <TableRow className="font-medium">
              <TableCell>Together</TableCell>
              <TableCell className="text-right">{rs(sum((r) => r.share))}</TableCell>
              <TableCell className="text-right">{rs(sum((r) => r.rec))}</TableCell>
              <TableCell className="text-right">{rs(sum((r) => r.last))}</TableCell>
              <TableCell className="text-right">{rs(sum((r) => r.sold))}</TableCell>
              <TableCell />
              <TableCell className="text-right">{rs(sum((r) => r.approved))}</TableCell>
              <TableCell colSpan={typing ? 3 : 2} />
            </TableRow>
          </TableBody>
        </Table>
        <p className="px-4 py-3 text-xs text-muted-foreground">
          Stock is how many months the shop&apos;s fast and medium pieces last at the suggested sales.{" "}
          {progress ? (progress.days_elapsed > 0 ? `Sold covers ${progress.days_elapsed} full days, to ${progress.basis.to}.` : "No full day of sales yet this month.") : "Sales so far could not be read."} A dash means there is no figure.
        </p>
      </CardContent>
    </Card>
  );

  return (
    <Shell title="Sales targets" email={email}>
      <CeoTabs current="/ceo/targets" />
      <p className="mt-2 text-sm">
        <Link href="/ceo" className="underline">Back to CEO</Link>
      </p>
      <ReadMore
        className="mt-3 text-sm text-muted-foreground"
        lines={3}
        text="One row for each shop, and Online. The company share is Shoaib's total split by the app. The suggestion is worked out from sales only and never mixed with the company total. Ata types the target for next month; approving writes it into the targets the managers see and records it beside the suggestion. A future month waits until the 1st."
      />
      {flag ? (
        <Alert variant={q.ok || q.w || q.no ? "success" : "error"} className="mt-4">
          <AlertDescription className="text-inherit">{flag}</AlertDescription>
        </Alert>
      ) : null}
      {proposals.map(([month, p]) => {
        const map = targets?.value.store_map ?? {};
        const live = targets?.value.months?.[month];
        const now = (code: string) => (live?.approved ? Number((live.retail as { stores?: { code: string; target?: number }[] } | undefined)?.stores?.find((s) => s.code === code)?.target) || 0 : 0);
        const ecomNow = live?.approved ? Number(live.ecom?.target) || 0 : 0;
        const rows = [...Object.keys(map).map((code) => ({ code, name: map[code], now: now(code), next: p.stores[code] })), { code: "ecom", name: "E-com", now: ecomNow, next: p.ecom ?? undefined }];
        const none = rows.filter((r) => !r.next && !r.now).map((r) => r.name);
        return (
          <Card key={month} className="mt-4">
            <CardContent>
              <p className="font-medium">{monthLabel(month)}: targets waiting for Ata</p>
              <p className="mt-1 text-sm text-muted-foreground">Last sent by {p.by} on {p.at}. Reason: {p.reason || "none given"}</p>
              <Table className="mt-3">
                <TableHeader>
                  <TableRow>
                    <TableHead>Shop</TableHead>
                    <TableHead className="text-right">Approved now</TableHead>
                    <TableHead className="text-right">Proposed</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((r) => (
                    <TableRow key={r.code}>
                      <TableCell>{r.name}</TableCell>
                      <TableCell className="text-right tabular-nums">{r.now ? num.format(r.now) : "—"}</TableCell>
                      <TableCell className="text-right tabular-nums">{r.next ? <span className="font-medium">{num.format(r.next.target)}</span> : <span className="text-muted-foreground">no change</span>}</TableCell>
                    </TableRow>
                  ))}
                  <TableRow>
                    <TableCell className="font-medium">Shops together</TableCell>
                    <TableCell className="text-right tabular-nums">{num.format(rows.reduce((a, r) => a + (r.code === "ecom" ? 0 : r.now), 0))}</TableCell>
                    <TableCell className="text-right tabular-nums font-medium">{num.format(rows.reduce((a, r) => a + (r.code === "ecom" ? 0 : r.next?.target ?? r.now), 0))}</TableCell>
                  </TableRow>
                  <TableRow className="font-semibold">
                    <TableCell>Mendeez total (shops + online)</TableCell>
                    <TableCell className="text-right tabular-nums">{num.format(rows.reduce((a, r) => a + r.now, 0))}</TableCell>
                    <TableCell className="text-right tabular-nums">{num.format(rows.reduce((a, r) => a + (r.next?.target ?? r.now), 0))}</TableCell>
                  </TableRow>
                </TableBody>
              </Table>
              {none.length ? <p className="mt-2 text-sm text-destructive">No target for: {none.join(", ")}. Approving makes the month live without them.</p> : null}
              {canApprove ? (
                <form action={decideProposal} className="mt-3 flex flex-wrap gap-2">
                  <input type="hidden" name="period" value={month} />
                  <input type="hidden" name="seen" value={proposalPrint(p)} />
                  <Button type="submit" name="answer" value="approve">Approve {monthLabel(month)}</Button>
                  <Button type="submit" name="answer" value="no" variant="outline">Turn down</Button>
                </form>
              ) : (
                <p className="mt-3 text-sm text-muted-foreground">Only Ata approves.</p>
              )}
            </CardContent>
          </Card>
        );
      })}
      {waiting.length ? (
        <div className="mt-4 grid gap-2">
          {waiting.map(({ month, row }) => (
            <form key={month} action={approveSetMonth}>
              <input type="hidden" name="period" value={month} />
              <input type="hidden" name="total" value={Number(row?.retail?.total) || 0} />
              <Alert variant="warning" className="rounded-xl p-4">
                <AlertDescription className="flex flex-wrap items-center gap-3 text-inherit">
                  <p className="min-w-0 flex-1">
                    <span className="font-medium">{monthLabel(month)} is set but not approved.</span> Retail {fmtM(Number(row?.retail?.total) || 0)}
                    {Number(row?.ecom?.target) > 0 ? `, e-com ${fmtM(Number(row?.ecom?.target))}` : ""}, set by {row?.set_by}
                    {row?.set_at ? ` on ${row.set_at}` : ""}
                    {row?.source ? ` (${row.source})` : ""}.
                    {row?.approval_withdrawn ? ` It was approved before${row.approval_withdrawn.approved_by ? ` by ${row.approval_withdrawn.approved_by}` : ""}; a number changed after that.` : ""} Nobody is measured on it until it is approved.
                  </p>
                  <Link href={`/retail/targets?month=${month}`} className="underline">See each shop</Link>
                  {canApprove ? <Button type="submit" size="sm">Approve {monthLabel(month)} as set</Button> : <span>Waiting for Ata.</span>}
                </AlertDescription>
              </Alert>
            </form>
          ))}
        </div>
      ) : null}
      <LinkTabs label="Month" items={window.map((m) => ({ href: `${CEO_TARGETS_PAGE}?month=${m}`, label: monthLabel(m), current: m === month }))} />
      {!projection ? <Card className="mt-4"><CardContent>The projection could not be computed: the sales feed did not answer. Reload in a minute.</CardContent></Card> : null}

      <p className="mt-4 text-sm">
        <span className="font-medium">{monthLabel(month)}</span>
        <span className="text-muted-foreground"> · {review.frozenOn ? `suggestion frozen on ${review.frozenOn}` : projection ? `live suggestion as of ${projection.value.as_of}` : "no suggestion"}</span>
      </p>
      {alreadyMonth?.approved ? (
        <Alert className="mt-2 border-0 bg-muted px-3">
          <AlertDescription className="text-inherit">
            Already in the targets: {alreadyMonth.status ?? "unset"}, retail {fmtM(Number(alreadyMonth.retail?.total ?? 0))}{alreadyMonth.approved_by ? `, approved by ${alreadyMonth.approved_by}` : ""}.{typing ? " Approving again replaces it." : ""}
          </AlertDescription>
        </Alert>
      ) : null}

      <Card className="mt-4">
        <CardContent className="grid gap-2 text-sm">
          {total ? (
            <p>
              <span className="font-medium">Company total Rs {num.format(total)}</span>
              {sum((r) => r.rec) != null ? <span className="text-muted-foreground"> · the suggestions add up to Rs {rs(sum((r) => r.rec))} ({pct((total / sum((r) => r.rec)! - 1) * 100)})</span> : null}
            </p>
          ) : board === "unread" ? (
            <p>The company total could not be read. Reload in a minute.</p>
          ) : (
            <p>
              Shoaib has not entered the company total for {monthLabel(month)}, so there is no share to show. <Link href={BOARD_PLAN_PAGE} className="underline">Company target</Link>
            </p>
          )}
          {review.split ? (
            <p className="text-muted-foreground">
              How it was split: {Math.round(BOARD_SPLIT.past * 100)}% by past sales (the suggestion) and {Math.round(BOARD_SPLIT.potential * 100)}% by potential (the average of the {BOARD_SPLIT.best_months} best full months of the last twelve). A shop with fast-selling stock for less than {CONFIG.stock_flag_months} months gets less, after counting what the other shops can spare
              {review.split.shortOfStock.length ? `: ${names(review.split.shortOfStock)}` : ". Now the other shops can cover every shop, so no share is cut"}.
              {review.split.noStock.length ? ` Stock is not known for ${names(review.split.noStock)}, so ${review.split.noStock.length === 1 ? "it is" : "they are"} marked as the average shop.` : ""} Factory stock is not counted. The shares add up to the total exactly, and they move when sales or stock change.
            </p>
          ) : total ? (
            <p className="text-destructive">The total cannot be split: the sales figures of the shops or of Online are missing.</p>
          ) : null}
          {review.split?.leftOut.length ? <p className="text-destructive">No share for {names(review.split.leftOut)}: no sales figures. The total is split over the others.</p> : null}
        </CardContent>
      </Card>

      {typing ? (
        <form key={month} action={approvePlan} className="mt-4 grid gap-4">
          <input type="hidden" name="period" value={typing.month} />
          {reviewTable}
          <Card>
            <CardContent className="grid gap-2 sm:grid-cols-3">
              <div className="grid gap-2">
                <Label htmlFor="tier">What you are approving</Label>
                <NativeSelect id="tier" name="tier" defaultValue="rec">
                  <NativeSelectOption value="low">Low end of the band</NativeSelectOption>
                  <NativeSelectOption value="rec">The suggestion</NativeSelectOption>
                  <NativeSelectOption value="high">High end of the band</NativeSelectOption>
                  <NativeSelectOption value="custom">My own numbers</NativeSelectOption>
                </NativeSelect>
              </div>
              <div className="grid gap-2 sm:col-span-2">
                <Label htmlFor="note">Note (optional, why you changed anything)</Label>
                <Textarea id="note" name="note" rows={2} maxLength={1000} className="field-sizing-fixed" />
              </div>
              <p className="text-sm text-muted-foreground sm:col-span-3">The numbers typed in the table are the ones approved. This choice is only the label in the record.</p>
            </CardContent>
          </Card>
          <div><Button type="submit">Approve {typing.label}</Button></div>
        </form>
      ) : (
        <div className="mt-4 grid gap-2">
          {reviewTable}
          <p className="text-sm text-muted-foreground">
            {canApprove ? <>Targets for this month are typed on <Link href={`/retail/targets?month=${month}`} className="underline">Month targets</Link>.</> : "Only Ata approves."}
          </p>
        </div>
      )}

      <h2 className="mt-10 text-sm font-medium uppercase tracking-wide text-muted-foreground">Decisions</h2>
      {recent.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">No decisions recorded yet.</p> : null}
      <ul className="mt-2 grid gap-2">
        {recent.map((d) => (
          <li key={`${d.id}-${d.at}`}>
            <Card>
              <CardContent>
                {d.kind === "plan" ? (
                  <span className="font-medium">{monthLabel(d.period)} plan{d.tier ? ` · ${d.tier} tier` : ""}</span>
                ) : (
                  <span className="font-medium">{d.subject} · {monthLabel(d.period)} target</span>
                )}
                {d.decided != null ? ` · chose ${fmtM(d.decided)}` : ""}
                {d.recommended != null ? ` against ${fmtM(d.recommended)} suggested` : ""}
                {(d as { status?: string }).status === "set" ? <Badge className="ml-2 rounded bg-amber-100 px-1.5 font-normal text-amber-900">set, not approved</Badge> : null}
                {d.withdrawn_at ? <Badge variant="secondary" className="ml-2 rounded px-1.5 font-normal">withdrawn</Badge> : null}
                <span className="text-muted-foreground"> · {d.by} · {d.at}</span>
                {d.note ? <p className="mt-1 text-muted-foreground">{d.note}</p> : null}
                {canApprove && d.kind === "plan" && !d.withdrawn_at ? (
                  <form action={withdrawPlan} className="mt-3 flex flex-wrap items-center gap-2">
                    <input type="hidden" name="period" value={d.period} />
                    <Input name="note" maxLength={1000} placeholder="Why withdrawn (optional)" aria-label={`Why ${monthLabel(d.period)} is withdrawn`} className="w-72" />
                    <Button type="submit" variant="outline" size="sm">Withdraw {monthLabel(d.period)} plan</Button>
                    <span className="text-xs text-muted-foreground">Marks the decision only. The month&apos;s targets stay as approved.</span>
                  </form>
                ) : null}
              </CardContent>
            </Card>
          </li>
        ))}
      </ul>
    </Shell>
  );
}
