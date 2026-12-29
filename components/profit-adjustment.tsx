import { ADJUSTMENT_FLAGS } from "@/lib/constants";
import type { FinanceInputs } from "@/lib/types";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { person } from "@/lib/access";
import { saveAdjustmentAction } from "@/lib/actions/finance";
import { isCeoApprover } from "@/lib/powers";

const money = (n: number) => (n < 0 ? "-Rs " : "Rs ") + new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 }).format(Math.abs(Math.round(n)));
const when = (iso: string) => (iso ? new Date(Date.parse(iso) + 5 * 3600_000).toISOString().slice(0, 16).replace("T", " ") : "");

/** The adjustment to the ledger's profit for one month: who typed it and every earlier figure. Only the CEO gets the form. */
export function ProfitAdjustment({ email, month, typed, back, flag }: { email: string; month: string; typed: FinanceInputs; back: "ceo" | "inputs"; flag?: string }) {
  const nameOf = (by: string) => (by ? person(by)?.name || by : "author not recorded");
  const msg = flag ? ADJUSTMENT_FLAGS[flag] : undefined;
  const earlier = typed.log.slice(0, -1).reverse();
  return (
    <Card id="adjustment">
      <CardContent className="grid gap-3">
        <p className="text-sm font-medium">Profit adjustment for {month}</p>
        {msg ? <Alert variant={msg[0] ? "success" : "error"}><AlertDescription className="text-inherit">{msg[1]}</AlertDescription></Alert> : null}
        <p className="text-sm">
          {typed.adjustment == null ? "None typed." : <>{money(typed.adjustment)}{typed.note ? ` · ${typed.note}` : ""}</>}
          {typed.adjustment != null || typed.adjustmentBy ? <span className="block text-xs text-muted-foreground">by {nameOf(typed.adjustmentBy)}{typed.adjustmentAt ? `, ${when(typed.adjustmentAt)}` : ""}</span> : null}
        </p>
        {isCeoApprover(email) ? (
          <form action={saveAdjustmentAction} className="flex flex-wrap items-end gap-3">
            <input type="hidden" name="month" value={month} />
            <input type="hidden" name="back" value={back} />
            <Label className="grid gap-1 leading-normal font-normal">
              <span className="text-muted-foreground">Adjustment (Rs, minus to lower the profit)</span>
              <Input name="adjustment" defaultValue={typed.adjustment ?? ""} className="w-40" />
            </Label>
            <Label className="grid gap-1 leading-normal font-normal">
              <span className="text-muted-foreground">What it is for</span>
              <Input name="note" maxLength={240} defaultValue={typed.note} className="w-64" />
            </Label>
            <Button type="submit" size="sm">Save adjustment</Button>
          </form>
        ) : (
          <p className="text-xs text-muted-foreground">Only the CEO types this figure.</p>
        )}
        {earlier.length ? (
          <ul className="text-xs text-muted-foreground">
            {earlier.map((l, i) => <li key={i}>Earlier: {l.amount == null ? "none" : money(l.amount)}{l.note ? ` · ${l.note}` : ""}, {nameOf(l.by)}{l.at ? `, ${when(l.at)}` : ""}</li>)}
          </ul>
        ) : null}
      </CardContent>
    </Card>
  );
}
