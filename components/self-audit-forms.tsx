// The shop's daily stock count: the form a shop types its counts into. Server components; the actions are in
// lib/actions/self-audit.ts. The book quantities are never sent here: the rows only carry names and sizes.
import { Button } from "@/components/ui/button";
import { recountCount, startCount, submitCount } from "@/lib/actions/self-audit";
import type { CountView } from "@/lib/live/self-audit-count";

const INPUT = "mt-1 w-24 rounded-md border bg-background px-2 py-1.5 text-sm tabular-nums";

const MESSAGES: Record<string, [string, string]> = {
  saved: ["emerald", "Saved."],
  missing: ["red", "Type a number for every card first. {left} still empty."],
  sizes: ["red", "Some cards need a number for each size. {left} cards are missing sizes."],
  closed: ["red", "Today's count is already submitted and closed."],
  already: ["red", "Today's counts are already in. Finish the recount below."],
  open: ["red", "Submit the counts first."],
  none: ["red", "Nothing is waiting for a recount."],
  "recount-sizes": ["red", "Type a number for every size of the cards to recount (0 if none)."],
  nofeed: ["red", "The stock feed for this shop is missing, so nothing can be counted until it is back."],
  rest: ["red", "Today is not a count day."],
  save: ["red", "The count could not be saved just now. Try again in a minute."],
};

/** Messages after a count action, from the ?saved / ?e / ?left query flags. */
export function CountNotice({ flag, left }: { flag: string | undefined; left: string | undefined }) {
  if (!flag) return null;
  const hit = MESSAGES[flag];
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
          <input name={`s|${id}|${s.bc}`} type="number" inputMode="numeric" min={0} step={1} className={INPUT} />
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
                  <input name={`n|${row.id}`} type="number" inputMode="numeric" min={0} step={1} className={INPUT} />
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
