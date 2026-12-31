"use client";

import { useRef, useState } from "react";
import { LoaderCircle, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { SlipField } from "@/components/slip-field";
import { checkRewardBill } from "@/lib/actions/reward-bill";
import { REWARD_PHOTOS_MAX_BYTES } from "@/lib/constants";
import { rewardPhotos } from "@/lib/shop-cash-rules";
import type { RewardCheck } from "@/lib/types";

const FIELD = "flex-col items-stretch gap-1 leading-normal font-normal";
const rs = (value: number) => "Rs " + Math.round(value).toLocaleString("en-PK");
const dayText = (day: string) => new Date(day + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

const REASONS: Record<string, string> = {
  bill: "Type the bill number first.",
  nobill: "That bill was not found for this shop since the 1st of last month. Check the number, or try again in a few minutes.",
  giftcard: "Gift card bills do not earn a reward.",
  nonumber: "A bill in this purchase has no valid customer number in GTech, so it earns no staff till reward (rule from 1 December 2026).",
  noreward: "This purchase is below the lowest reward slab, so it earns no till reward.",
  paid: "The reward on this purchase is already recorded in full.",
  forbidden: "This login cannot check bills for that shop.",
  "2": "The bill could not be checked just now. Try again in a minute.",
};

/**
 * The staff till reward part of the expense form, laid out as in the old dashboard: the amount and what it is for are
 * filled in from the bill, and "Check the bill" shows the whole purchase before saving. The server works the amount out
 * again when the entry is saved, so the two filled-in fields are not sent.
 */
export function RewardBillFields({ store }: { store: string }) {
  const [bill, setBill] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<RewardCheck | null>(null);
  const asked = useRef(0); // an answer for a bill number that was changed meanwhile is dropped

  async function check() {
    const mine = ++asked.current;
    if (!bill.trim()) return setResult({ flag: "bill" });
    setBusy(true);
    setResult(null);
    let answer: RewardCheck;
    try {
      answer = await checkRewardBill(store, bill);
    } catch {
      answer = { flag: "2" };
    }
    if (mine !== asked.current) return;
    setBusy(false);
    setResult(answer);
  }

  const found = result?.purchase;
  const payable = found && !result.flag ? found : null;
  const photos = payable ? rewardPhotos(payable.bills) : [];
  return (
    <>
      <Label className={FIELD}>
        Amount in Rs
        <Input readOnly tabIndex={-1} value={payable ? payable.due.toLocaleString("en-PK") : ""} placeholder="filled in from the bill" className="bg-muted/50" />
      </Label>
      <Label className={FIELD}>
        What for
        <Input readOnly tabIndex={-1} value={payable ? payable.what : ""} placeholder="filled in from the bill" className="bg-muted/50" />
      </Label>
      <div className="col-span-full rounded-lg bg-muted/50 p-3">
        <p className="text-xs text-muted-foreground">Type the bill number from the GTech receipt. The dashboard finds the whole purchase (split bills included) and works out the reward. The customer&apos;s number must be on the bill.</p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Input
            name="bill"
            required
            maxLength={40}
            aria-label="Bill number of the purchase"
            placeholder="e.g. SMAT-110926-0007"
            autoComplete="off"
            className="min-w-52 flex-1 bg-background"
            value={bill}
            onChange={(e) => {
              asked.current++;
              setBill(e.target.value);
              setBusy(false);
              setResult(null);
            }}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault(); // Enter checks the bill; it does not save the form
              void check();
            }}
          />
          <Button type="button" onClick={() => void check()} disabled={busy}>
            {busy ? <LoaderCircle className="animate-spin" aria-hidden /> : <Search aria-hidden />}
            {busy ? "Checking…" : "Check the bill"}
          </Button>
        </div>
        <div aria-live="polite">
          {found ? (
            <div className="mt-3 text-sm">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p>
                  <b className="font-medium">{found.bills.length > 1 ? `Purchase of ${found.bills.length} bills` : "Bill found"}</b>
                  {` · ${dayText(found.day)} · sold by ${found.sellers.map((s) => (found.sellers.length > 1 ? `${s.name} ${s.pct}%${s.rs ? ` (${rs(s.rs)})` : ""}` : s.name)).join(" + ")}`}
                </p>
                {payable ? <span className="font-medium text-emerald-700">{payable.paid > 0 ? `Top-up ${rs(payable.due)} (of ${rs(payable.reward)})` : `Reward ${rs(payable.due)}`}</span> : <span className="font-medium text-red-700">No reward</span>}
              </div>
              <Table className="mt-2">
                <TableHeader>
                  <TableRow>
                    <TableHead>Bill</TableHead>
                    <TableHead>Time</TableHead>
                    <TableHead>Customer</TableHead>
                    <TableHead className="text-right">Net</TableHead>
                    <TableHead>Paid by</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {found.bills.map((b) => (
                    <TableRow key={b.no}>
                      <TableCell>{b.no}</TableCell>
                      <TableCell>{b.time}</TableCell>
                      <TableCell>
                        {b.customer || "no name"} · {b.phone || <span className="text-red-700">no valid number</span>}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{rs(b.net)}</TableCell>
                      <TableCell>{[b.card > 0 ? `card ${rs(b.card)}` : "", b.cash > 0 ? `cash ${rs(b.cash)}` : ""].filter(Boolean).join(" + ") || "—"}</TableCell>
                    </TableRow>
                  ))}
                  {found.bills.length > 1 ? (
                    <TableRow className="font-medium">
                      <TableCell colSpan={3}>Purchase</TableCell>
                      <TableCell className="text-right tabular-nums">{rs(found.net)}</TableCell>
                      <TableCell />
                    </TableRow>
                  ) : null}
                </TableBody>
              </Table>
            </div>
          ) : null}
          {result?.flag ? <p className="mt-2 text-sm text-red-700">{REASONS[result.flag] || REASONS["2"]}</p> : null}
        </div>
        {photos.length ? (
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {photos.map((photo) => (
              <SlipField key={photo.field} name={photo.field} label={photo.label} required maxBytes={Math.floor(REWARD_PHOTOS_MAX_BYTES / photos.length)} />
            ))}
          </div>
        ) : (
          <p className="mt-2 text-xs text-muted-foreground">Check the bill first. The photos it needs are asked for here: one of each bill, and the card slip if any of it was paid by card.</p>
        )}
      </div>
    </>
  );
}
