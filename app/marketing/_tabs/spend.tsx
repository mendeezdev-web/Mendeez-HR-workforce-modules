import { Info } from "@/components/info";
import { CATEGORY_LABEL, CYCLE_LABEL, SECTION, SPEND_CATEGORIES, SPEND_CURRENCIES, SPEND_CYCLES, SPEND_STATUSES, SPEND_STATUS_LABEL } from "@/lib/constants";
import type { SpendItem } from "@/lib/types";
import Link from "next/link";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { deleteSpendItemAction, saveSpendItemAction } from "@/lib/actions/marketing";
import { getMeta, metaConfigured, metaProblem } from "@/lib/api/meta";
import { adChannelViews } from "@/lib/live/ad-channels";
import { usdRates } from "@/lib/api/fx";
import { loadSpend, monthlyPkr, spendSummary } from "@/lib/live/marketing-spend";
import { Field, money, Notice, pkr } from "./ui";

function amountText(it: SpendItem) {
  if (it.amount === null || it.amount === undefined) return "no amount";
  const suffix = it.billing_cycle === "annual" ? "/yr" : it.billing_cycle === "monthly" ? "/mo" : it.billing_cycle === "usage" ? " usage" : " once";
  const sym = it.currency.toUpperCase() === "PKR" ? "PKR " : "$";
  return `${sym}${pkr.format(Number(it.amount))}${suffix}`;
}

export async function SpendTab({ edit, ok, error }: { edit?: string; ok?: string; error?: string }) {
  const [doc, fx] = await Promise.all([loadSpend(), usdRates()]);
  const s = spendSummary(doc.items, fx.pkr);
  const adding = edit === "new";
  const selected = edit && !adding ? doc.items.find((i) => String(i.id) === edit) ?? null : null;

  return (
    <>
      <p className="mt-4 text-sm text-muted-foreground"><Info label="How this works">Every platform, subscription and ad-spend line for marketing, with the card that pays it and upcoming charges. {fx.pkr ? `Dollar lines are converted at today's market rate: 1 USD = ${fx.pkr.toFixed(2)} PKR.` : "Today's exchange rate could not be read, so dollar lines are not in the rupee totals."} Saves are kept in the app database; the legacy dashboard keeps its own copy.</Info></p>
      <Notice ok={ok} error={error} />

      <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardContent>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Monthly run-rate</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{money(s.monthly)}</p>
            <p className="mt-1 text-sm text-muted-foreground">{s.unconverted ? `without ${s.unconverted} dollar line${s.unconverted === 1 ? "" : "s"}: no exchange rate` : fx.pkr ? `about $${pkr.format(Math.round(s.monthly / fx.pkr))} a month` : "all lines are in rupees"}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Active lines</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{s.active}</p>
            <p className="mt-1 text-sm text-muted-foreground">of {s.total} tracked</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Cash due, 30 days</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{money(s.cashDue)}</p>
            <p className="mt-1 text-sm text-muted-foreground">upcoming charges</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Unpriced lines</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{s.unpriced}</p>
            <p className="mt-1 text-sm text-muted-foreground">enter an amount to complete the run-rate</p>
          </CardContent>
        </Card>
      </div>

      <div className="mt-4 flex justify-end">
        <Link href="/marketing?view=spend&edit=new" className={buttonVariants({ size: "sm" })}>
          + Add spend line
        </Link>
      </div>

      {adding || selected ? <SpendEditor item={selected} usdRate={fx.pkr} /> : null}

      <Card className="mt-2 py-0">
        <CardContent className="px-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Platform</TableHead>
                <TableHead>Category</TableHead>
                <TableHead className="text-right">Amount</TableHead>
                <TableHead>Card</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Next charge</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {doc.items.length ? (
                doc.items.map((it) => (
                  <TableRow key={it.id}>
                    <TableCell>
                      <Link href={`/marketing?view=spend&edit=${it.id}`} className="font-medium hover:underline">
                        {it.platform}
                      </Link>
                      {it.notes ? <p className="text-xs text-muted-foreground">{it.notes}</p> : null}
                    </TableCell>
                    <TableCell className="text-xs">{CATEGORY_LABEL[it.category] ?? it.category}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {it.amount === null || it.amount === undefined ? <span className="text-amber-700">no amount</span> : amountText(it)}
                    </TableCell>
                    <TableCell>{it.card_label || <span className="text-amber-700">tag card</span>}</TableCell>
                    <TableCell>{SPEND_STATUS_LABEL[it.status] ?? it.status}</TableCell>
                    <TableCell className="text-right tabular-nums text-muted-foreground">{it.next_charge_date || "—"}</TableCell>
                  </TableRow>
                ))
              ) : (
                <TableRow>
                  <TableCell colSpan={6} className="text-muted-foreground">
                    No spend lines yet. The base list is not set yet; lines you add are saved in the app. Use “Add spend line” to log a platform, subscription or ad-spend line.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      <p className="mt-2 text-xs text-muted-foreground"><Info label="How this works">Monthly run-rate counts every line, as the legacy ledger did. Annual lines are spread over 12 months; one-time lines are not counted monthly.</Info></p>

      <AdSpendLedger />
    </>
  );
}

function SpendEditor({ item, usdRate }: { item: SpendItem | null; usdRate: number | null }) {
  return (
    <section className="mt-4">
      <Card className="text-base">
        <CardContent>
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="font-medium">{item ? `Edit ${item.platform}` : "Add spend line"}</h2>
            <Link href="/marketing?view=spend" className="text-xs text-muted-foreground hover:text-foreground">
              Close
            </Link>
          </div>
          <form action={saveSpendItemAction} className="mt-3 grid gap-3 sm:grid-cols-3">
            {item ? <input type="hidden" name="id" value={item.id} /> : null}
            <Field label="Platform *" className="sm:col-span-2">
              <Input name="platform" required defaultValue={item?.platform ?? ""} placeholder="e.g., Meta Ads, Canva Teams, fal.ai" />
            </Field>
            <Field label="Category">
              <NativeSelect name="category" defaultValue={item?.category ?? "subscription"} className="w-full">
                {SPEND_CATEGORIES.map((c) => (
                  <NativeSelectOption key={c} value={c}>
                    {CATEGORY_LABEL[c]}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Status">
              <NativeSelect name="status" defaultValue={item?.status ?? "active"} className="w-full">
                {SPEND_STATUSES.map((st) => (
                  <NativeSelectOption key={st} value={st}>
                    {SPEND_STATUS_LABEL[st]}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Amount">
              <Input name="amount" type="number" step="0.01" min="0" defaultValue={item?.amount ?? ""} />
            </Field>
            <Field label="Currency">
              <NativeSelect name="currency" defaultValue={item?.currency ?? "USD"} className="w-full">
                {SPEND_CURRENCIES.map((c) => (
                  <NativeSelectOption key={c} value={c}>
                    {c}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Billing cycle">
              <NativeSelect name="billing_cycle" defaultValue={item?.billing_cycle ?? "monthly"} className="w-full">
                {SPEND_CYCLES.map((c) => (
                  <NativeSelectOption key={c} value={c}>
                    {CYCLE_LABEL[c]}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Card / payment method">
              <Input name="card_label" defaultValue={item?.card_label ?? ""} placeholder="e.g., Mendeez Visa" />
            </Field>
            <Field label="Next charge date">
              <Input name="next_charge_date" type="date" defaultValue={item?.next_charge_date ?? ""} />
            </Field>
            <Field label="Notes" className="sm:col-span-3">
              <Textarea name="notes" rows={2} defaultValue={item?.notes ?? ""} />
            </Field>
            <div className="sm:col-span-3">
              <Button type="submit">{item ? "Save changes" : "Add spend line"}</Button>
            </div>
          </form>

          {item ? (
            <form action={deleteSpendItemAction} className="mt-4 flex flex-wrap items-center gap-3 border-t pt-4">
              <input type="hidden" name="id" value={item.id} />
              <Label className="leading-normal font-normal">
                <Checkbox name="confirm" value="yes" />
                Delete this spend line (permanent)
              </Label>
              <Button type="submit" variant="destructive" size="sm">
                Delete
              </Button>
            </form>
          ) : null}
          {item ? <p className="mt-3 text-xs text-muted-foreground">Monthly cost in PKR: {money(monthlyPkr(item, usdRate))}</p> : null}
        </CardContent>
      </Card>
    </section>
  );
}

// Meta spend is read live from the Ads API (same 10-minute cache as the Overview tab). Google, TikTok, Snapchat
// and SMS have no feed yet, so they show as not connected. Nothing is read from data/marketing/.
async function AdSpendLedger() {
  let meta: Awaited<ReturnType<typeof getMeta>> | null = null;
  let note = "";
  if (!metaConfigured()) note = "Meta is not connected: META_ACCESS_TOKEN is not set.";
  else {
    try {
      meta = await getMeta();
    } catch (e) {
      note = metaProblem(e);
    }
  }
  const channels = await adChannelViews();
  const others = ["SMS"];

  return (
    <>
      <h2 className={SECTION}>Ad and SMS spend this month</h2>
      <p className="mt-2 text-sm text-muted-foreground">Meta is read live when this page opens, month to date, all Mendeez ad accounts. TikTok, Snapchat and Google are read live once connected under Ad accounts; until then the last daily Supermetrics pull is shown with its date. None of it is added to the run-rate above.</p>
      {note ? (
        <Card className="mt-2">
          <CardContent>
            <p>{note}</p>
          </CardContent>
        </Card>
      ) : null}
      <Card className="mt-2 py-0">
        <CardContent className="px-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Channel</TableHead>
                <TableHead className="text-right">This month</TableHead>
                <TableHead className="text-right">Last 7 days</TableHead>
                <TableHead className="text-right">Purchases</TableHead>
                <TableHead className="text-right">ROAS</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow>
                <TableCell>Meta</TableCell>
                {meta ? (
                  <>
                    <TableCell className="text-right tabular-nums">{money(meta.month.spend)}</TableCell>
                    <TableCell className="text-right tabular-nums">{money(meta.week.spend)}</TableCell>
                    <TableCell className="text-right tabular-nums">{pkr.format(Math.round(meta.month.purchases))}</TableCell>
                    <TableCell className="text-right tabular-nums">{meta.month.roas.toFixed(2)}</TableCell>
                  </>
                ) : (
                  <TableCell className="text-right text-muted-foreground" colSpan={4}>no figures</TableCell>
                )}
              </TableRow>
              {channels.map((c) => (
                <TableRow key={c.id}>
                  <TableCell>{c.label}{c.live ? <span className="text-muted-foreground"> · {c.source === "supermetrics" ? "live via Supermetrics" : "live"}</span> : c.asOf ? <span className="text-muted-foreground"> · pulled {c.asOf}{c.old ? " (old)" : ""}</span> : null}</TableCell>
                  {c.asOf && c.refused ? (
                    <TableCell className="text-right text-muted-foreground" colSpan={4}>not added: {c.refused}</TableCell>
                  ) : c.asOf ? (
                    <>
                      <TableCell className="text-right tabular-nums">{money(c.month?.spend)}</TableCell>
                      <TableCell className="text-right tabular-nums">{money(c.week?.spend)}</TableCell>
                      <TableCell className="text-right tabular-nums">{c.month ? pkr.format(Math.round(c.month.purchases)) : "—"}</TableCell>
                      <TableCell className="text-right tabular-nums">{c.month && c.month.spend > 0 ? (c.month.revenue / c.month.spend).toFixed(2) : "—"}</TableCell>
                    </>
                  ) : (
                    <TableCell className="text-right text-muted-foreground" colSpan={4}>{c.liveError ? "live read failed" : "not connected"}</TableCell>
                  )}
                </TableRow>
              ))}
              {others.map((name) => (
                <TableRow key={name}>
                  <TableCell>{name}</TableCell>
                  <TableCell className="text-right text-muted-foreground" colSpan={4}>not connected</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </>
  );
}
