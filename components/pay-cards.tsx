import { Info } from "@/components/info";
import { FormBusy } from "@/components/form-busy";
import { CARD_ENTRIES_PANEL_INPUT, CARD_ENTRIES_PANEL_LABEL, SMALL } from "@/lib/constants";
import type { PayCard } from "@/lib/types";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { addPayCardAction, deletePayCardAction, editPayCardAction } from "@/lib/actions/card-entries";

// The payment cards on Card Balances: pick one to see only its balance, months and entries, and set the cards up.
// A card is a nickname and the last 4 digits of its number; the full number is never typed or kept.
// Server component: plain links and forms.

type Bal = { card: PayCard; balance: number; n: number; waiting: number };

function CardFields({ c }: { c?: PayCard }) {
  return (
    <>
      <label className={CARD_ENTRIES_PANEL_LABEL}>
        Card name
        <input name="name" required maxLength={40} defaultValue={c?.name ?? ""} placeholder="e.g. Meta ads card" className={`${CARD_ENTRIES_PANEL_INPUT} w-48`} />
      </label>
      <label className={CARD_ENTRIES_PANEL_LABEL}>
        Last 4 digits
        <input name="card4" required inputMode="numeric" pattern="[0-9]{4}" minLength={4} maxLength={4} defaultValue={c?.card4 ?? ""} placeholder="1234" className={`${CARD_ENTRIES_PANEL_INPUT} w-24`} />
      </label>
    </>
  );
}

/**
 * One tile per card with its balance, and "All cards". `href(id)` is the page filtered to that card ("" = all).
 * `money` writes a dollar amount in the page's currency.
 */
export function PayCardPicker({ balances, selected, href, money, allBalance, canManage, back }: {
  balances: Bal[]; selected: string; href: (card: string) => string; money: (usd: number) => string; allBalance: number | null; canManage: boolean; back: string;
}) {
  const tile = (on: boolean) => `block rounded-xl p-3 text-sm transition ${on ? "bg-primary text-primary-foreground" : "bg-card text-card-foreground ring-1 ring-foreground/10 hover:ring-foreground/30"}`;
  const dim = (on: boolean) => (on ? "text-primary-foreground/80" : "text-muted-foreground");
  return (
    <section id="pay-cards" className="mt-4">
      <h2 className="text-sm font-medium uppercase tracking-wide text-muted-foreground">Cards</h2>
      {balances.length ? (
        <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <Link href={href("")} aria-current={!selected ? "true" : undefined} className={tile(!selected)}>
            <span className="block font-medium">All cards</span>
            <span className="mt-1 block text-lg font-semibold tabular-nums">{allBalance == null ? "—" : money(allBalance)}</span>
            <span className={`block text-xs ${dim(!selected)}`}>{balances.length} card{balances.length === 1 ? "" : "s"}</span>
          </Link>
          {balances.map((b) => {
            const on = selected === b.card.id;
            return (
              <Link key={b.card.id} href={href(b.card.id)} aria-current={on ? "true" : undefined} className={tile(on)}>
                <span className="block font-medium">{b.card.name} <span className={`font-normal ${dim(on)}`}>••{b.card.card4}</span></span>
                <span className="mt-1 block text-lg font-semibold tabular-nums">{b.n ? money(b.balance) : "—"}</span>
                <span className={`block text-xs ${dim(on)}`}>{b.n ? `${b.n} entr${b.n === 1 ? "y" : "ies"}${b.waiting ? ` · ${b.waiting} awaiting review` : ""}` : "Nothing entered yet"}</span>
              </Link>
            );
          })}
        </div>
      ) : (
        <p className="mt-2 text-sm text-muted-foreground">No card is set up yet, so entries are not on any card.{canManage ? " Add your cards below; after that every top-up and spend is entered on one of them and each card shows its own balance." : ""}</p>
      )}

      {canManage ? (
        <details className="mt-2 rounded-xl bg-card p-3 ring-1 ring-foreground/10">
          <summary className="cursor-pointer text-sm font-medium">Set up cards</summary>
          <p className="mt-2 text-xs text-muted-foreground"><Info label="How this works">A card is a name you choose and the last 4 digits of its number. The full card number is never typed or kept.</Info></p>
          <form action={addPayCardAction} className="mt-3 flex flex-wrap items-end gap-2">
            <input type="hidden" name="back" value={back} />
            <CardFields />
            <Button type="submit" size="sm">Add card</Button>
          </form>
          {balances.length ? (
            <ul className="mt-4 grid gap-3 text-sm">
              {balances.map((b) => (
                <li key={b.card.id} className="flex flex-wrap items-end gap-2 border-t pt-3">
                  <form action={editPayCardAction} className="flex flex-wrap items-end gap-2">
                    <input type="hidden" name="back" value={back} />
                    <input type="hidden" name="id" value={b.card.id} />
                    <CardFields c={b.card} />
                    <button type="submit" className={SMALL}>Save<FormBusy /></button>
                  </form>
                  {b.n ? (
                    <span className="pb-1 text-xs text-muted-foreground">{b.n} entr{b.n === 1 ? "y" : "ies"} on it, so it cannot be removed</span>
                  ) : (
                    <form action={deletePayCardAction}>
                      <input type="hidden" name="back" value={back} />
                      <input type="hidden" name="id" value={b.card.id} />
                      <button type="submit" className={`${SMALL} text-red-700`}>Remove<FormBusy /></button>
                    </form>
                  )}
                </li>
              ))}
            </ul>
          ) : null}
        </details>
      ) : null}
    </section>
  );
}
