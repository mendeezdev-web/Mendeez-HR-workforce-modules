import { BUY_ERRORS, BUY_OKS } from "@/lib/constants";
import type { BuyAsk, BuyAskEffect } from "@/lib/types";
import Link from "next/link";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { decideBuyAsk } from "@/lib/actions/buy";
import { buyAsksForAta } from "@/lib/live/buy-limits";
import { isCeoApprover } from "@/lib/powers";

const num = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });
const money = (n: number) => `Rs ${num.format(Math.round(n))}`;

function Row({ ask, effect, ceiling }: { ask: BuyAsk; effect: BuyAskEffect | null; ceiling: number | null }) {
  const line = ask.line;
  const lines = effect?.lines ?? [];
  const over = effect && ceiling != null ? effect.total - ceiling : 0;
  const unpriced = lines.filter((l) => !(l.cost_each > 0)).map((l) => l.cat);
  return (
    <li className="text-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <span>
          {line ? `Add ${line.cat}, ${num.format(line.pcs)} pieces, for ${line.supplier.split(" (")[0]}` : `Send order ${ask.draft}${effect ? ` to ${effect.supplier.split(" (")[0]}` : ""}`}
          <span className="block text-xs text-muted-foreground">{ask.at.slice(0, 16)} · by {ask.by_name}</span>
        </span>
        <span className="font-medium tabular-nums">{line ? money(line.pcs * line.cost_each) : effect ? money(effect.cost) : ""}</span>
      </div>
      <p className="mt-1">Reason: {ask.reason}</p>
      {effect ? (
        <p className="mt-1 text-xs text-muted-foreground">
          {line ? `Order ${effect.draft} becomes ${money(effect.cost)}: ` : "In it: "}
          {lines.map((l) => `${l.cat} ${num.format(l.pcs)}`).join(", ")}. {line ? "Drafted and sent would be" : "Drafted and sent is"} {money(effect.total)}
          {ceiling == null ? "; no open-to-buy is set for this month." : over > 0 ? `, ${money(over)} over the open-to-buy of ${money(ceiling)}.` : `, inside the open-to-buy of ${money(ceiling)}.`}
          {unpriced.length ? ` Cost not known: ${unpriced.join(", ")}.` : ""}
        </p>
      ) : (
        <p className="mt-1 text-xs text-amber-700">This order can no longer be approved. Decline it.</p>
      )}
      <form action={decideBuyAsk} className="mt-2 flex flex-wrap items-center gap-1.5">
        <input type="hidden" name="id" value={ask.id} />
        <input type="hidden" name="seen" value={effect?.print ?? ""} />
        <Input name="note" maxLength={200} placeholder="Note (needed to decline)" aria-label={`Note for ${ask.id}`} className="h-8 w-48" />
        {effect ? <Button type="submit" size="sm" name="decision" value="approved">Approve</Button> : null}
        <Button type="submit" size="sm" variant="outline" name="decision" value="declined">Decline</Button>
      </form>
    </li>
  );
}

/** Buying orders that wait for Ata: over the open-to-buy, or above Ata's own amount. Nothing for anybody else. */
export async function BuyAsks({ email, flag }: { email: string; flag?: string }) {
  if (!isCeoApprover(email)) return null;
  const waiting = await buyAsksForAta().catch(() => null);
  const text = flag ? BUY_OKS[flag] ?? BUY_ERRORS[flag] : "";
  return (
    <section id="buying">
      {text ? <Alert variant={flag && BUY_OKS[flag] ? "success" : "error"} className="mt-4"><AlertDescription className="text-inherit">{text}</AlertDescription></Alert> : null}
      {!waiting ? <Alert variant="error" className="mt-4"><AlertDescription className="text-inherit">The buying orders could not be read, so what waits for you there is not shown. Reload in a minute.</AlertDescription></Alert> : null}
      {waiting?.list.length ? (
        <Card className="mt-6">
          <CardContent>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-sm font-medium">Buying orders for your approval ({waiting.list.length})</h2>
              <Link href="/planning?view=buy#drafts" className="text-xs underline">Open the orders</Link>
            </div>
            <ul className="mt-3 grid gap-3">
              {waiting.list.map(({ ask, effect }) => <Row key={ask.id} ask={ask} effect={effect} ceiling={waiting.ceiling} />)}
            </ul>
          </CardContent>
        </Card>
      ) : null}
    </section>
  );
}
