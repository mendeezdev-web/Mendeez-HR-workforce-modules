import { TARGETS_ERRORS } from "@/lib/constants";
import type { CeoDecision, LiveProjection, TargetProposal } from "@/lib/types";
import Link from "next/link";
import { Shell } from "@/components/shell";
import { CeoTabs } from "../_tabs";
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
import { readAppConfigRow } from "@/lib/live/app-config";
import { fmtM, monthLabel } from "@/lib/projection/engine";
import { getLiveProjection } from "@/lib/live/projection-live";

export const dynamic = "force-dynamic";

const num = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });

function errorText(code: string | undefined): string {
  if (!code) return "";
  if (code.startsWith("store:")) return `Shop ${code.slice(6)} is not in the store list. Nothing was saved.`;
  if (code.startsWith("amount:")) return `The target for shop ${code.slice(7)} must be a whole number of rupees above zero. Nothing was saved.`;
  return TARGETS_ERRORS[code] ?? "";
}

export default async function CeoTargetsPage({ searchParams }: { searchParams: Promise<{ e?: string; ok?: string; w?: string; no?: string }> }) {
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
  const waiting = monthTargetsWindow(pakistanNow(new Date()).month)
    .map((m) => ({ month: m, row: targets?.value.months?.[m] }))
    .filter((w) => w.row && !w.row.approved && w.row.set_by);
  // The log also holds the older target approvals (kind 'target', no tier), so the type is wider than CeoDecision.
  const decisions = await readAppConfigRow<{ decisions?: (Partial<CeoDecision> & { id: string; kind: string; period: string; subject?: string; by: string; at: string; superseded_at?: string; withdrawn_at?: string })[] }>("ceo_decisions");

  const proposal = projection?.value.proposal ?? null;
  const shops = projection?.value.stores ?? [];
  const recent = (decisions?.value.decisions ?? []).filter((d) => !d.superseded_at).slice(-8).reverse();
  const flag = q.ok
    ? `Approved ${monthLabel(q.ok)}. The managers see it on their targets now.`
    : q.no
      ? `Turned down: the proposal for ${monthLabel(q.no)} is removed. No target changed.`
    : q.w
      ? `Withdrawn: ${monthLabel(q.w)} is marked withdrawn in the log. The month's targets were not changed.`
      : errorText(q.e);
  const alreadyMonth = proposal ? targets?.value.months?.[proposal.month] : undefined;

  return (
    <Shell title="Sales targets" email={email}>
      <CeoTabs current="/ceo/targets" />
      <p className="mt-2 text-sm">
        <Link href="/ceo" className="underline">Back to CEO</Link>
      </p>
      <ReadMore
        className="mt-3 text-sm text-muted-foreground"
        lines={3}
        text="The projection's tiers for next month, for every shop and e-com. Pick a number for each shop, or keep the recommendation. Approving writes the month into the targets the managers see, and records your number beside the one suggested. A future month waits as proposed until the 1st."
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
      {!projection ? <Card className="mt-4"><CardContent>The projection could not be computed: the sales feed did not answer. Reload in a minute.</CardContent></Card> : null}
      {projection && !proposal ? <Card className="mt-4"><CardContent>The projection has no proposal for next month yet.</CardContent></Card> : null}

      {proposal ? (
        <>
          <p className="mt-4 text-sm">
            <span className="font-medium">{proposal.label}</span>
            <span className="text-muted-foreground"> · {proposal.frozen ? `frozen on ${proposal.taken_on}` : `live numbers as of ${projection?.value.as_of}`}</span>
          </p>
          {alreadyMonth?.approved ? (
            <Alert className="mt-2 border-0 bg-muted px-3">
              <AlertDescription className="text-inherit">
                Already in the targets: {alreadyMonth.status ?? "unset"}, retail {fmtM(Number(alreadyMonth.retail?.total ?? 0))}{alreadyMonth.approved_by ? `, approved by ${alreadyMonth.approved_by}` : ""}. Approving again replaces it.
              </AlertDescription>
            </Alert>
          ) : null}

          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            {(["low", "rec", "high"] as const).map((t) => (
              <Card key={t}>
                <CardContent>
                  <p className="text-xs uppercase tracking-wide text-muted-foreground">{t === "rec" ? "Recommended" : t === "low" ? "Low" : "High"}</p>
                  <p className="mt-1 text-2xl font-semibold tabular-nums">{fmtM(proposal.tiers[t].network)}</p>
                  {proposal.tiers[t].ecom != null ? <p className="text-xs text-muted-foreground">E-com {fmtM(proposal.tiers[t].ecom!)}</p> : null}
                </CardContent>
              </Card>
            ))}
          </div>

          <form action={approvePlan} className="mt-6 grid gap-4">
            <input type="hidden" name="period" value={proposal.month} />
            <Card>
              <CardContent className="grid gap-2 sm:grid-cols-3">
                <div className="grid gap-2">
                  <Label htmlFor="tier">Tier you are approving</Label>
                  <NativeSelect id="tier" name="tier" defaultValue="rec">
                    <NativeSelectOption value="low">Low</NativeSelectOption>
                    <NativeSelectOption value="rec">Recommended</NativeSelectOption>
                    <NativeSelectOption value="high">High</NativeSelectOption>
                    <NativeSelectOption value="custom">Custom (my own numbers)</NativeSelectOption>
                  </NativeSelect>
                </div>
                <div className="grid gap-2 sm:col-span-2">
                  <Label htmlFor="note">Note (optional, why you changed anything)</Label>
                  <Textarea id="note" name="note" rows={2} maxLength={1000} className="field-sizing-fixed" />
                </div>
              </CardContent>
            </Card>

            <Card className="py-0">
              <CardContent className="px-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Shop</TableHead>
                      <TableHead className="text-right">Low</TableHead>
                      <TableHead className="text-right">Recommended</TableHead>
                      <TableHead className="text-right">High</TableHead>
                      <TableHead>Target (PKR)</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {shops.map((s) => {
                      const rec = proposal.tiers.rec.stores[s.code];
                      return (
                        <TableRow key={s.code}>
                          <TableCell>{s.name}</TableCell>
                          <TableCell className="text-right tabular-nums">{num.format(Math.round(proposal.tiers.low.stores[s.code] ?? 0))}</TableCell>
                          <TableCell className="text-right tabular-nums">{num.format(Math.round(rec ?? 0))}</TableCell>
                          <TableCell className="text-right tabular-nums">{num.format(Math.round(proposal.tiers.high.stores[s.code] ?? 0))}</TableCell>
                          <TableCell>
                            <Input name={`store.${s.code}`} inputMode="numeric" defaultValue={rec == null ? "" : String(Math.round(rec))} aria-label={`Target for ${s.name}`} className="w-36" required />
                          </TableCell>
                        </TableRow>
                      );
                    })}
                    {proposal.tiers.rec.ecom != null ? (
                      <TableRow>
                        <TableCell>E-com</TableCell>
                        <TableCell className="text-right tabular-nums">{num.format(Math.round(proposal.tiers.low.ecom ?? 0))}</TableCell>
                        <TableCell className="text-right tabular-nums">{num.format(Math.round(proposal.tiers.rec.ecom))}</TableCell>
                        <TableCell className="text-right tabular-nums">{num.format(Math.round(proposal.tiers.high.ecom ?? 0))}</TableCell>
                        <TableCell>
                          <Input name="ecom" inputMode="numeric" defaultValue={String(Math.round(proposal.tiers.rec.ecom))} aria-label="E-com target" className="w-36" />
                        </TableCell>
                      </TableRow>
                    ) : null}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
            <div>
              {canApprove ? <Button type="submit">Approve {proposal.label}</Button> : <span className="text-sm text-muted-foreground">Only Ata approves.</span>}
            </div>
          </form>
        </>
      ) : null}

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
