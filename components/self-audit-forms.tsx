// The shop's daily stock count: the form a shop types its counts into. Server components; the actions are in
// lib/actions/self-audit.ts. The book quantities are never sent here: the rows only carry names and sizes.
import { REASON_ERROR_TEXT, SELF_AUDIT_FORMS_INPUT, SELF_AUDIT_FORMS_MESSAGES } from "@/lib/constants";
import type { CountView } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { recountCount, saveCountReason, startCount, submitCount } from "@/lib/actions/self-audit";

/** Messages after a count action, from the ?saved / ?e / ?left query flags. */
export function CountNotice({ flag, left }: { flag: string | undefined; left: string | undefined }) {
  if (!flag) return null;
  const hit = SELF_AUDIT_FORMS_MESSAGES[flag];
  if (!hit) return null;
  const [tone, text] = hit;
  return (
    <p className={`mt-3 rounded-md px-3 py-2 text-sm ${tone === "red" ? "bg-red-50 text-red-700" : "bg-emerald-50 text-emerald-800"}`}>
      {text.replace("{left}", left || "0")}
    </p>
  );
}

function SizeInputs({ id, sizes }: { id: string; sizes: { bc: string; size: string }[] }) {
  return (
    <div className="mt-2 flex flex-wrap gap-3">
      {sizes.map((s) => (
        <label key={s.bc} className="text-sm">
          {s.size}
          <input name={`s|${id}|${s.bc}`} type="number" inputMode="numeric" min={0} step={1} className={SELF_AUDIT_FORMS_INPUT} />
        </label>
      ))}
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
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <h2 className="text-sm font-medium">Today&apos;s count</h2>
      <p className="text-xs text-muted-foreground">{view.code ? `Code ${view.code} · ` : ""}{area}Due by {view.deadline}</p>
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
        <form action={submitCount} className="mt-3 space-y-3">
          {shopField}
          {view.rows.map((row) => (
            <fieldset key={row.id} className="rounded-xl bg-card p-4 ring-1 ring-foreground/10">
              <legend className="px-1 text-sm font-medium">
                {row.design}
                {row.desc ? <span className="text-muted-foreground"> · {row.desc}</span> : null}
                {row.colour ? <span className="text-muted-foreground"> · {row.colour}</span> : null}
              </legend>
              {row.sizesRequired ? (
                <SizeInputs id={row.id} sizes={row.sizes} />
              ) : (
                <label className="mt-2 block text-sm">
                  Pieces
                  <input name={`n|${row.id}`} type="number" inputMode="numeric" min={0} step={1} className={SELF_AUDIT_FORMS_INPUT} />
                </label>
              )}
            </fieldset>
          ))}
          <div className="flex items-center gap-3">
            <Button type="submit" size="sm">Submit today&apos;s count</Button>
            <span className="text-xs text-muted-foreground">{view.rows.length} cards</span>
          </div>
        </form>
      </section>
    );
  }

  if (view.status === "recount") {
    return (
      <section className="mt-6">
        {head}
        <p className="mt-2 text-sm text-amber-700">Some cards were off. Count each of them again, by size.</p>
        <form action={recountCount} className="mt-3 space-y-3">
          {shopField}
          {view.rows.map((row) => (
            <fieldset key={row.id} className="rounded-xl bg-card p-4 ring-1 ring-foreground/10">
              <legend className="px-1 text-sm font-medium">
                {row.design}
                {row.desc ? <span className="text-muted-foreground"> · {row.desc}</span> : null}
                {row.colour ? <span className="text-muted-foreground"> · {row.colour}</span> : null}
              </legend>
              <SizeInputs id={row.id} sizes={row.sizes} />
            </fieldset>
          ))}
          <Button type="submit" size="sm">Save the recount</Button>
        </form>
      </section>
    );
  }

  if (view.status === "explain") {
    return (
      <section className="mt-6">
        {head}
        <p className="mt-2 text-sm text-amber-700">
          {view.unexplained} {view.unexplained === 1 ? "card is" : "cards are"} still off after the recount. The reason and photo step is not in this dashboard yet, so it has to be finished on the existing count page.
        </p>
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
    <form action={saveCountReason} className="flex flex-wrap items-center gap-2 border-t py-2">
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
  return <p className={`mt-3 rounded-md px-3 py-2 text-sm ${flag === "reason-saved" ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700"}`}>{text}</p>;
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
        <section className="mt-4 rounded-xl bg-card p-4 ring-1 ring-red-300">
          <h2 className="text-sm font-medium">Tell us why · وجہ بتائیں</h2>
          <p className="mt-1 mb-2 text-sm text-muted-foreground">These days were missed, finished late or not finished. Pick the reason and add a few words, so the area manager, finance and audit can see what happened.</p>
          {need.map((x) => <ReasonRow key={x.date} shop={shop} date={x.date} status={x.status} reasons={reasons} />)}
        </section>
      ) : null}
      {todayOpen ? (
        <section className="mt-4 rounded-xl bg-card px-4 py-3 text-sm ring-1 ring-foreground/10">
          {todayRemark ? (
            <p>Today: <span className="font-medium">{todayRemark.reason}</span>{todayRemark.note ? ` · ${todayRemark.note}` : ""} <span className="text-muted-foreground">({todayRemark.by})</span></p>
          ) : (
            <details>
              <summary className="cursor-pointer">Can&apos;t count today? Tell us now · آج گنتی نہیں ہو سکتی؟</summary>
              <ReasonRow shop={shop} date={today} status="pending" reasons={reasons} />
            </details>
          )}
        </section>
      ) : null}
    </>
  );
}
