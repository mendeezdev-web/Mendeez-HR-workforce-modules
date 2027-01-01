// The shop's daily stock count: the form a shop types its counts into. Server components; the actions are in
// lib/actions/self-audit.ts. The book quantities are never sent here: the rows only carry names and sizes.
import { ArticleThumb } from "@/components/article-thumb";
import { Info } from "@/components/info";
import { Disclosure } from "@/components/disclosure";
import { REASON_ERROR_TEXT, SELF_AUDIT_FORMS_MESSAGES } from "@/lib/constants";
import type { CountView } from "@/lib/types";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { SlipField } from "@/components/cash-forms";
import { CountDraftForm } from "@/components/count-draft-form";
import { explainCount, recountCount, saveCountReason, startCount, submitCount } from "@/lib/actions/self-audit";

/** Messages after a count action, from the ?saved / ?e / ?left query flags. */
export function CountNotice({ flag, left }: { flag: string | undefined; left: string | undefined }) {
  if (!flag) return null;
  const hit = SELF_AUDIT_FORMS_MESSAGES[flag];
  if (!hit) return null;
  const [tone, text] = hit;
  return (
    <Alert variant={tone === "red" ? "error" : "success"} className="mt-3 px-3">
      <AlertDescription className="text-inherit">{text.replace("{left}", left || "0")}</AlertDescription>
    </Alert>
  );
}

function SizeInputs({ id, sizes }: { id: string; sizes: { bc: string; size: string }[] }) {
  return (
    <div className="flex w-full flex-wrap gap-2">
      {sizes.map((s) => (
        <Label key={s.bc} className="gap-1.5 text-xs leading-normal font-normal text-muted-foreground">
          <span className="min-w-6 text-right font-medium">{s.size}</span>
          <Input name={`s|${id}|${s.bc}`} type="number" inputMode="numeric" min={0} step={1} className={SIZE_INPUT} />
        </Label>
      ))}
    </div>
  );
}

// Big enough to hit with a thumb, and the number is typed at 16px so a phone does not zoom in on focus.
const COUNT_INPUT = "h-10 w-24 shrink-0 bg-background px-3 text-right text-base tabular-nums placeholder:text-sm placeholder:text-muted-foreground/70 md:text-base";
const SIZE_INPUT = "h-10 w-16 bg-background px-2 text-right text-base tabular-nums md:text-base";
const COUNT_GRID = "mt-3 grid items-start gap-2 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4";

/** One card to count: the design and colour on the left, the box (or the size boxes underneath) on the right. */
function CountCard({ row, children }: { row: { design: string; desc?: string | null; colour?: string | null; img?: string | null }; children: React.ReactNode }) {
  return (
    <Card className="py-0 focus-within:ring-2 focus-within:ring-ring/60">
      <CardContent className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-3 py-2.5">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <ArticleThumb src={row.img} size={48} />
          <div className="min-w-0">
            <p className="truncate text-sm font-medium">{row.design}{row.colour ? <span className="font-normal text-muted-foreground"> · {row.colour}</span> : null}</p>
            {row.desc ? <p className="truncate text-xs text-muted-foreground">{row.desc}</p> : null}
          </div>
        </div>
        {children}
      </CardContent>
    </Card>
  );
}

/** The save button stays at the bottom of the screen, so a long list never has to be scrolled to its end to save. */
function SubmitBar({ label, cards }: { label: string; cards: number }) {
  return (
    <div className="sticky bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-10 col-span-full md:bottom-0 -mx-1 flex items-center gap-3 border-t bg-background/95 px-1 py-3 backdrop-blur">
      <Button type="submit">{label}</Button>
      <span className="text-xs text-muted-foreground">{cards} cards</span>
    </div>
  );
}

/** `shop`: the shop being counted, sent with every form (head office may count for a shop it can see). */
export function CountForm({ view, shop }: { view: CountView; shop: string }) {
  const shopField = <input type="hidden" name="shop" value={shop} />;
  if (view.status === "rest") {
    return <p className="mt-4 text-sm text-muted-foreground">Today is not a count day.</p>;
  }
  if (view.status === "nofeed") {
    return <p className="mt-4 text-sm text-red-700">The stock feed for this shop is missing, so nothing can be counted until it is back.</p>;
  }
  const area = view.area ? `Today's area: ${view.area}. ` : "";
  const head = (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-base font-semibold">Today&apos;s count</h2>
      <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        {view.area ? <span>{area.replace(/\. $/, "")}</span> : null}
        {view.code ? <Badge variant="secondary" className="bg-muted font-normal text-muted-foreground tabular-nums">Code {view.code}</Badge> : null}
        <Badge variant="secondary" className="bg-amber-100 text-amber-800">Due by {view.deadline}</Badge>
      </p>
    </div>
  );

  if (view.status === "open") {
    return (
      <section className="mt-6">
        {head}
        {!view.startedAt ? (
          <form action={startCount} className="mt-3">
            {shopField}
            <Button type="submit" size="sm" variant="outline">Start the count</Button>
          </form>
        ) : (
          <p className="mt-2 text-xs text-muted-foreground">Started {view.startedAt.slice(11, 16)}. Type one number per card. Sizes only where the card asks for them.</p>
        )}
        <CountDraftForm action={submitCount} store={shop} date={view.date} step="count" className={COUNT_GRID}>
          {shopField}
          {view.rows.map((row) => (
            <CountCard key={row.id} row={row}>
              {row.sizesRequired ? (
                <SizeInputs id={row.id} sizes={row.sizes} />
              ) : (
                <Input name={`n|${row.id}`} type="number" inputMode="numeric" min={0} step={1} placeholder="Pieces" aria-label={`Pieces of ${row.design}${row.colour ? " " + row.colour : ""}`} className={COUNT_INPUT} />
              )}
            </CountCard>
          ))}
          <SubmitBar label="Submit today's count" cards={view.rows.length} />
        </CountDraftForm>
      </section>
    );
  }

  if (view.status === "recount") {
    return (
      <section className="mt-6">
        {head}
        <p className="mt-2 text-sm text-amber-700">Some cards were off. Count each of them again, by size.</p>
        <CountDraftForm action={recountCount} store={shop} date={view.date} step="recount" className={COUNT_GRID}>
          {shopField}
          {view.rows.map((row) => (
            <CountCard key={row.id} row={row}>
              <SizeInputs id={row.id} sizes={row.sizes} />
            </CountCard>
          ))}
          <SubmitBar label="Save the recount" cards={view.rows.length} />
        </CountDraftForm>
      </section>
    );
  }

  if (view.status === "explain") {
    return (
      <section className="mt-6">
        {head}
        <p className="mt-2 text-sm text-amber-700">
          {view.unexplained} {view.unexplained === 1 ? "card is" : "cards are"} still off after the recount. Give each one a reason and one photo of the counted pieces{view.code ? <> with the code <span className="font-semibold tabular-nums">{view.code}</span> written on paper</> : null}. Today&apos;s count closes when every card has its reason.
        </p>
        {!view.reasons.length ? (
          <Alert variant="error" className="mt-3 px-3">
            <AlertDescription className="text-inherit">No reasons are set up for the stock count yet, so a reason cannot be saved. Ask head office to add them to the stock count settings.</AlertDescription>
          </Alert>
        ) : (
          <div className="mt-3 grid items-start gap-3 lg:grid-cols-2">
            {view.explain.map((row) => (
              <form key={row.id} action={explainCount}>
                <Card size="sm">
                  <CardContent className="flex flex-col gap-3">
                    {shopField}
                    <input type="hidden" name="id" value={row.id} />
                    <div className="flex min-w-0 items-center gap-3">
                      <ArticleThumb src={row.img} size={48} />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">{row.design}{row.colour ? <span className="font-normal text-muted-foreground"> · {row.colour}</span> : null}</p>
                        {row.desc ? <p className="truncate text-xs text-muted-foreground">{row.desc}</p> : null}
                      </div>
                    </div>
                    <Label className="flex-col items-stretch gap-1 leading-normal font-normal">
                      Reason
                      <NativeSelect name="reason" required defaultValue="">
                        <NativeSelectOption value="" disabled>Pick a reason</NativeSelectOption>
                        {view.reasons.map((reason) => <NativeSelectOption key={reason.key} value={reason.key}>{reason.label}{reason.ur ? ` · ${reason.ur}` : ""}</NativeSelectOption>)}
                      </NativeSelect>
                    </Label>
                    <Label className="flex-col items-stretch gap-1 leading-normal font-normal">
                      A few words (optional)
                      <Input name="note" maxLength={200} placeholder="What happened" />
                    </Label>
                    <SlipField label="Photo of the counted pieces" required />
                    <div>
                      <Button type="submit" size="sm">Save the reason</Button>
                    </div>
                  </CardContent>
                </Card>
              </form>
            ))}
          </div>
        )}
      </section>
    );
  }

  return (
    <section className="mt-6">
      {head}
      <p className="mt-2 text-sm text-muted-foreground">
        {view.submittedAt ? `Submitted ${view.submittedAt.slice(11, 16)}${view.onTime === false ? " (late)" : ""}.` : ""} {view.status === "closed" ? "Today's count is closed." : ""}
      </p>
    </section>
  );
}

const REASON_STATUS: Record<string, string> = { missed: "missed", late: "finished late", incomplete: "not finished", explain: "not finished", recount: "not finished", pending: "today", counting: "today" };

function reasonDay(iso: string) {
  return new Date(iso + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}

function ReasonRow({ shop, date, status, reasons }: { shop: string; date: string; status: string; reasons: string[] }) {
  return (
    <form action={saveCountReason} className="flex max-w-4xl flex-wrap items-center gap-2 border-t py-2 first-of-type:border-t-0">
      <input type="hidden" name="shop" value={shop} />
      <input type="hidden" name="date" value={date} />
      <p className="min-w-32 text-sm">
        <span className="font-medium">{reasonDay(date)}</span> <span className="text-muted-foreground">{REASON_STATUS[status] || status}</span>
      </p>
      <NativeSelect name="reason" required defaultValue="" aria-label={`Reason for ${reasonDay(date)}`}>
        <NativeSelectOption value="">Pick the reason · وجہ</NativeSelectOption>
        {reasons.map((r) => <NativeSelectOption key={r} value={r}>{r}</NativeSelectOption>)}
      </NativeSelect>
      <Input name="note" maxLength={300} placeholder="What happened (a few words)" aria-label={`What happened on ${reasonDay(date)}`} className="min-w-44 flex-1" />
      <Button type="submit" size="sm">Save</Button>
    </form>
  );
}

/** The message after a reason is saved or refused (?e=reason-...). */
export function ReasonNotice({ flag }: { flag: string | undefined }) {
  const text = flag ? REASON_ERROR_TEXT[flag] : "";
  if (!text) return null;
  return (
    <Alert variant={flag === "reason-saved" ? "success" : "error"} className="mt-3 px-3">
      <AlertDescription className="text-inherit">{text}</AlertDescription>
    </Alert>
  );
}

/**
 * "Tell us why": the count days of the last two weeks that were missed, finished late or not finished and have no reason
 * yet, each with a reason to pick and a few words. And for today, while the count is still open, a way to say now that
 * the shop cannot count. The area manager, finance and audit see the reasons on the day list.
 */
export function ReasonBox({ shop, need, reasons, today, todayOpen, todayRemark }: { shop: string; need: { date: string; status: string }[]; reasons: string[]; today: string; todayOpen: boolean; todayRemark: { reason: string; note: string; by: string } | null }) {
  if (!need.length && !todayOpen) return null;
  return (
    <>
      {need.length ? (
        <section className="mt-4">
          <Card className="bg-red-50/40 ring-red-200">
            <CardContent>
              <h2 className="mb-1 text-sm font-medium">Tell us why · وجہ بتائیں{" "}<Info>These days were missed, finished late or not finished. Pick the reason and add a few words, so the area manager, finance and audit can see what happened.</Info></h2>
              {need.map((x) => <ReasonRow key={x.date} shop={shop} date={x.date} status={x.status} reasons={reasons} />)}
            </CardContent>
          </Card>
        </section>
      ) : null}
      {todayOpen ? (
        <section className="mt-4">
          <Card className="py-0">
            <CardContent className="px-4 py-3">
              {todayRemark ? (
                <p>Today: <span className="font-medium">{todayRemark.reason}</span>{todayRemark.note ? ` · ${todayRemark.note}` : ""} <span className="text-muted-foreground">({todayRemark.by})</span></p>
              ) : (
                <Disclosure summary={<>Can&apos;t count today? Tell us now · آج گنتی نہیں ہو سکتی؟</>} triggerClassName="py-0 font-normal" contentClassName="px-1 pb-0">
                  <ReasonRow shop={shop} date={today} status="pending" reasons={reasons} />
                </Disclosure>
              )}
            </CardContent>
          </Card>
        </section>
      ) : null}
    </>
  );
}
