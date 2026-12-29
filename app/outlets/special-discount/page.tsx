import { BlockLoading } from "@/components/block-loading";
import { Suspense } from "react";
import { Shell } from "@/components/shell";
import { NavMenu } from "@/components/nav-menu";
import { ReadMore } from "@/components/read-more";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { canOpen, requireModule } from "@/lib/access";
import { isCeoApprover } from "@/lib/powers";
import { requireUser } from "@/lib/session";
import { pickShop, scopedCodes, scopedShopsOrLeave } from "@/lib/access-shops";
import { recordSpecialDiscount, reviewSpecialDiscount } from "@/lib/actions/special-discount";
import { dbConfigured } from "@/lib/api/gtech";
import { listEntries } from "@/lib/live/special-discount";
import { getSpecialDiscountCheck } from "@/lib/live/special-discount-check";
import { CHECK_DAYS, CHECK_STATUS_TEXT, effectivePct, problemRows } from "@/lib/special-discount-check";
import { shopByCode } from "@/lib/shops";
import { SD_CATEGORIES, SD_CATEGORY_LABEL, SD_ERROR_TEXT, STANDARD_PCT, type SdError } from "@/lib/special-discount";

export const dynamic = "force-dynamic";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });

export default async function SpecialDiscountPage({ searchParams }: { searchParams: Promise<{ shop?: string; e?: string; saved?: string; reviewed?: string }> }) {
  // the CEO room can open the log without the outlets module: it is where the CEO confirms or disputes entries
  const email = await requireModule(canOpen(await requireUser(), "ceo") ? "ceo" : "outlets");
  const q = await searchParams;
  const shops = await scopedShopsOrLeave(email);
  const shop = pickShop(shops, q.shop);
  const codes = await scopedCodes(email);
  const entries = await listEntries(codes).catch(() => null);
  const isCeo = canOpen(email, "ceo");
  const problem = q.e ? (q.e in SD_ERROR_TEXT ? SD_ERROR_TEXT[q.e as SdError] : q.e === "save" ? "It could not be saved. Nothing was recorded; try again." : q.e === "review-who" ? "Only the CEO screen can confirm or dispute an entry." : "Something went wrong. Nothing was recorded.") : "";

  return (
    <Shell title="Special discount" email={email}>
      <ReadMore
        lines={3}
        className="text-sm text-muted-foreground"
        text={`The special ${STANDARD_PCT}% discount is for CEO-approved cases only: VIPs, friends, relatives, mall management and staff. The shop calls the CEO before billing. It is the one manual bill allowed, and each use is recorded here with the customer's name and phone, the bill number, the percent and the amount, the reason, and the CEO's approval (a screenshot of his WhatsApp message, or his message typed in). Nothing is billed at this discount without an entry.`}
      />

      {shops.length > 1 ? (
        <div className="mt-4">
          <NavMenu label="Shop" items={shops.map((s) => ({ href: `/outlets/special-discount?shop=${s.code}`, label: s.name, current: s.code === shop.code }))} />
        </div>
      ) : null}

      {problem ? <Alert variant="error" role="alert" className="mt-4"><AlertDescription className="text-inherit">{problem}</AlertDescription></Alert> : null}
      {q.saved ? <Alert variant="success" className="mt-4"><AlertDescription className="text-inherit">Recorded as {q.saved}.</AlertDescription></Alert> : null}
      {q.reviewed ? <Alert variant="success" className="mt-4"><AlertDescription className="text-inherit">Review saved.</AlertDescription></Alert> : null}

      <form action={recordSpecialDiscount} className="mt-4">
        <Card>
          <CardContent className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <h2 className="text-sm font-medium sm:col-span-2 xl:col-span-4">Record a use</h2>
            {shops.length > 1 ? (
              <div className="grid gap-1.5">
                <Label htmlFor="sd-shop">Shop</Label>
                <NativeSelect id="sd-shop" name="shop" defaultValue={shop.code}>
                  {shops.map((s) => <NativeSelectOption key={s.code} value={s.code}>{s.name}</NativeSelectOption>)}
                </NativeSelect>
              </div>
            ) : <input type="hidden" name="shop" value={shop.code} />}
            <div className="grid gap-1.5"><Label htmlFor="sd-customer">Customer name</Label><Input id="sd-customer" name="customer" required maxLength={80} /></div>
            <div className="grid gap-1.5"><Label htmlFor="sd-phone">Customer phone</Label><Input id="sd-phone" name="phone" required inputMode="tel" placeholder="03xx-xxxxxxx" /></div>
            <div className="grid gap-1.5"><Label htmlFor="sd-bill">Manual bill number</Label><Input id="sd-bill" name="bill" required maxLength={30} /></div>
            <div className="grid gap-1.5"><Label htmlFor="sd-pct">Percent</Label><Input id="sd-pct" name="pct" required inputMode="decimal" defaultValue={String(STANDARD_PCT)} /></div>
            <div className="grid gap-1.5"><Label htmlFor="sd-amount">Discount amount (Rs)</Label><Input id="sd-amount" name="amount" required inputMode="numeric" pattern="[0-9,]+" placeholder="0" /></div>
            <div className="grid gap-1.5">
              <Label htmlFor="sd-category">For</Label>
              <NativeSelect id="sd-category" name="category" required defaultValue="">
                <NativeSelectOption value="" disabled>Pick one</NativeSelectOption>
                {SD_CATEGORIES.map((c) => <NativeSelectOption key={c} value={c}>{SD_CATEGORY_LABEL[c]}</NativeSelectOption>)}
              </NativeSelect>
            </div>
            <div className="grid gap-1.5 sm:col-span-2"><Label htmlFor="sd-reason">Reason</Label><Input id="sd-reason" name="reason" required maxLength={200} placeholder="Who the customer is and why" /></div>
            <div className="grid gap-1.5 sm:col-span-2">
              <Label htmlFor="sd-approval">CEO&apos;s approval, typed (copy his message)</Label>
              <Textarea id="sd-approval" name="approval_text" rows={2} maxLength={600} placeholder="Or attach the screenshot instead" />
            </div>
            <div className="grid gap-1.5 sm:col-span-2">
              <Label htmlFor="sd-photo">CEO&apos;s approval, screenshot (JPEG or PNG)</Label>
              <Input id="sd-photo" name="approval_photo" type="file" accept="image/jpeg,image/png" />
            </div>
            <Button type="submit" className="w-fit">Record</Button>
          </CardContent>
        </Card>
      </form>

      <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">{shops.length > 1 && codes === undefined ? "Every shop" : "Your shops"}, newest first</h2>
      {entries === null ? (
        <p className="mt-2 text-sm text-muted-foreground">The log could not be read just now. Reload in a minute.</p>
      ) : (
        <Card className="mt-2 py-0">
          <CardContent className="px-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>No.</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>Shop</TableHead>
                  <TableHead>Customer</TableHead>
                  <TableHead>Bill</TableHead>
                  <TableHead className="text-right">%</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  <TableHead>For and why</TableHead>
                  <TableHead>CEO approval</TableHead>
                  <TableHead>Recorded by</TableHead>
                  <TableHead>CEO review</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {entries.map((e) => (
                  <TableRow key={e.id}>
                    <TableCell className="font-medium">{e.id}</TableCell>
                    <TableCell className="whitespace-nowrap">{e.date}</TableCell>
                    <TableCell>{shopByCode(e.shop)?.name || e.shop}</TableCell>
                    <TableCell>{e.customer}<span className="block text-xs text-muted-foreground">{isCeo ? e.phone : `…${e.phone.slice(-4)}`}</span></TableCell>
                    <TableCell>{e.bill}</TableCell>
                    <TableCell className={`text-right tabular-nums ${e.pct !== STANDARD_PCT ? "font-medium text-red-700" : ""}`}>{e.pct}{e.pct !== STANDARD_PCT ? <span className="block text-xs">not {STANDARD_PCT}</span> : null}</TableCell>
                    <TableCell className="text-right tabular-nums">Rs {pkr.format(e.amount)}</TableCell>
                    <TableCell>{SD_CATEGORY_LABEL[e.category]}<span className="block text-xs text-muted-foreground">{e.reason}</span></TableCell>
                    <TableCell className="max-w-56">
                      {e.approval_slip ? <a href={`/api/cash/slip?id=${encodeURIComponent(e.approval_slip)}`} target="_blank" rel="noreferrer" className="underline">Screenshot</a> : null}
                      {e.approval_text ? <span className="block text-xs text-muted-foreground">{e.approval_text}</span> : null}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">{e.by}<span className="block text-xs text-muted-foreground">{e.at}</span></TableCell>
                    <TableCell className="min-w-48">
                      {e.review ? (
                        <span className={e.review.status === "confirmed" ? "text-emerald-700" : "font-medium text-red-700"}>
                          {e.review.status === "confirmed" ? "Confirmed" : "Disputed"}
                          <span className="block text-xs text-muted-foreground">{e.review.by} · {e.review.at}{e.review.note ? ` · ${e.review.note}` : ""}</span>
                        </span>
                      ) : <span className="text-amber-700">Waiting</span>}
                      {isCeoApprover(email) ? (
                        <form action={reviewSpecialDiscount} className="mt-2 flex flex-wrap items-center gap-2">
                          <input type="hidden" name="id" value={e.id} />
                          <input type="hidden" name="shop" value={shop.code} />
                          <Input name="note" placeholder="Note (needed to dispute)" className="h-8 w-44" maxLength={200} />
                          <Button type="submit" name="status" value="confirmed" size="sm">Confirm</Button>
                          <Button type="submit" name="status" value="disputed" size="sm" variant="outline">Dispute</Button>
                        </form>
                      ) : null}
                    </TableCell>
                  </TableRow>
                ))}
                {!entries.length ? <TableRow><TableCell colSpan={11} className="text-muted-foreground">No special discount has been recorded yet.</TableCell></TableRow> : null}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {dbConfigured() ? (
        <Suspense fallback={<BlockLoading label="GTech cross-check" kind="table" />}>
          <CheckBlock codes={codes} isCeo={isCeo} />
        </Suspense>
      ) : null}
    </Shell>
  );
}

// The log against GTech: bills GTech holds with an unusual discount type and no log entry, and log entries GTech does not
// back up. Read-only; it never changes the log or a bill.
async function CheckBlock({ codes, isCeo }: { codes: string[] | undefined; isCeo: boolean }) {
  const result = await getSpecialDiscountCheck(codes).catch(() => null);
  const phone = (p: string) => (isCeo ? p : p ? `…${p.slice(-4)}` : "");
  return (
    <section className="mt-6">
      <h2 className="text-sm font-medium">GTech cross-check, last {CHECK_DAYS} days</h2>
      <ReadMore
        lines={3}
        className="mt-1 text-sm text-muted-foreground"
        text="The log is filled in after the bill, so it cannot show a discount nobody logged. This checks it against GTech. First, bills GTech holds with an unusual discount type (anything but the usual offers, vouchers and card discounts) that have no log entry. Second, log entries GTech does not back up: the bill is missing, sits at another shop, or shows a different percent or amount. It does not stop a discount; it shows what to ask the shop about."
      />
      {!result ? (
        <Alert variant="warning" className="mt-3"><AlertDescription className="text-inherit">GTech did not answer, so the cross-check is not shown. Reload in a minute.</AlertDescription></Alert>
      ) : (
        <>
          <h3 className="mt-4 text-sm font-medium">In GTech with a special-type discount, not in the log ({result.unlogged.length})</h3>
          {result.unlogged.length ? (
            <Card className="mt-2 py-0 ring-red-300">
              <CardContent className="px-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Date</TableHead>
                      <TableHead>Shop</TableHead>
                      <TableHead>Bill</TableHead>
                      <TableHead>GTech discount type</TableHead>
                      <TableHead className="text-right">Off</TableHead>
                      <TableHead className="text-right">Amount</TableHead>
                      <TableHead>Customer</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {result.unlogged.map((b) => (
                      <TableRow key={b.bill}>
                        <TableCell className="whitespace-nowrap">{b.date}</TableCell>
                        <TableCell>{shopByCode(b.shop)?.name || b.shop}</TableCell>
                        <TableCell>{b.bill}</TableCell>
                        <TableCell className="font-medium text-red-700">{b.dtype}{b.manual > 0 ? <span className="block text-xs">manual {b.manual}%</span> : null}</TableCell>
                        <TableCell className="text-right tabular-nums">{effectivePct(b)}%</TableCell>
                        <TableCell className="text-right tabular-nums">Rs {pkr.format(b.disc)}</TableCell>
                        <TableCell>{b.customer}<span className="block text-xs text-muted-foreground">{phone(b.phone)}</span></TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          ) : (
            <Alert variant="success" className="mt-2"><AlertDescription className="text-inherit">None. Every bill with an unusual discount type has a log entry.</AlertDescription></Alert>
          )}

          {(() => {
            const bad = problemRows(result.logged);
            const waiting = result.logged.filter((r) => r.status === "waiting").length;
            return (
              <>
                <h3 className="mt-4 text-sm font-medium">In the log, but GTech disagrees ({bad.length})</h3>
                {bad.length ? (
                  <Card className="mt-2 py-0 ring-red-300">
                    <CardContent className="px-0">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Entry</TableHead>
                            <TableHead>Date</TableHead>
                            <TableHead>Shop</TableHead>
                            <TableHead>Bill</TableHead>
                            <TableHead>Problem</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {bad.map((r) => (
                            <TableRow key={r.entry.id}>
                              <TableCell className="font-medium">{r.entry.id}</TableCell>
                              <TableCell className="whitespace-nowrap">{r.entry.date}</TableCell>
                              <TableCell>{shopByCode(r.entry.shop)?.name || r.entry.shop}</TableCell>
                              <TableCell>{r.entry.bill}</TableCell>
                              <TableCell className="text-red-700">{CHECK_STATUS_TEXT[r.status]}<span className="block text-xs">{r.note}</span></TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </CardContent>
                  </Card>
                ) : (
                  <Alert variant="success" className="mt-2">
                    <AlertDescription className="text-inherit">
                      {result.logged.length ? "Every entry that is in GTech agrees with it." : "No entries in this window."}
                      {waiting ? ` ${waiting} recent ${waiting === 1 ? "entry is" : "entries are"} not in GTech yet.` : ""}
                    </AlertDescription>
                  </Alert>
                )}
              </>
            );
          })()}
        </>
      )}
    </section>
  );
}
