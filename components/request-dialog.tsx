"use client";

import { OPEN_REQUEST_STATUSES } from "@/lib/constants";
import type { RequestRow } from "@/lib/types";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { LoaderCircle } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";
import { requestDialogAction } from "@/lib/actions/requests";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });

type Mode = "" | "assign" | "done" | "reject" | "cancel" | "reopen";

const MODES: Record<Exclude<Mode, "">, { button: string; save: string; help: string }> = {
  assign: { button: "Assign", save: "Save", help: "Puts a person on it. The request stays open." },
  done: { button: "Close as done", save: "Close request", help: "The work is finished. Add what it cost, or leave 0." },
  reject: { button: "Not approved", save: "Close request", help: "Closes it as not approved. A note is needed." },
  cancel: { button: "Cancel request", save: "Close request", help: "Closes it as cancelled. A note is optional." },
  reopen: { button: "Reopen", save: "Reopen request", help: "Puts it back in the open list as new, with nobody on it. The days allowed count again from today." },
};

function tone(row: RequestRow) {
  if (row.overdue || (row.priority === "urgent" && OPEN_REQUEST_STATUSES.includes(row.status) && !row.looksFixed)) return "text-red-700";
  if (row.looksFixed || row.status === "done") return "text-emerald-700";
  if (row.status === "assigned" || row.backlog) return "text-amber-700";
  return "text-muted-foreground";
}

function money(value: number | null) {
  return value == null ? "" : ` · Rs ${pkr.format(value)}`;
}

function Fact({ label, value }: { label: string; value: string }) {
  if (!value) return null;
  return (
    <div>
      <dt className="text-xs uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className="mt-0.5">{value}</dd>
    </div>
  );
}

/**
 * One request in the Admin and IT list (`as="card"`) or in the Retail > Shop requests table (`as="link"`: only the
 * item, as a link). It opens a dialog with the whole request and its history; a desk owner
 * (`canAct`) can assign it, close it or reopen it there. `row` is what the list already shows, nothing more is fetched.
 */
export function RequestCard({ row: r, canAct, from, as = "card" }: { row: RequestRow; canAct: boolean; from: "/admin-desk" | "/retail/requests"; as?: "card" | "link" }) {
  const router = useRouter();
  const live = OPEN_REQUEST_STATUSES.includes(r.status);
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<Mode>("");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();

  function onSave(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!mode) return;
    const data = new FormData(e.currentTarget);
    const get = (k: string) => String(data.get(k) ?? "");
    setError("");
    start(async () => {
      const res = await requestDialogAction(from, r.id, mode, { assignee: get("assignee"), due: get("due"), cost: get("cost"), note: get("note") });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setOpen(false);
      setMode("");
      router.refresh();
    });
  }

  const flags = [
    r.overdue ? "Overdue" : "",
    r.backlog ? "Backlog" : "",
    r.looksFixed ? "Looks fixed on the walk" : "",
    r.reopened ? "Reopened before" : "",
    r.cameBack ? "Came back after a fix" : "",
  ].filter(Boolean);
  const walk = r.source === "walk";

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) {
          setMode("");
          setError("");
        }
      }}
    >
      {as === "link" ? (
        <DialogTrigger render={<Button variant="link" className="h-auto cursor-pointer justify-start p-0 text-left whitespace-normal text-inherit underline" />}>{r.item}</DialogTrigger>
      ) : (
      <Card className="py-0 hover:ring-foreground/25 has-focus-visible:ring-2 has-focus-visible:ring-ring">
        <CardContent className="px-0">
          <DialogTrigger
            render={<Button variant="ghost" className={`block h-auto w-full cursor-pointer rounded-xl text-left font-normal whitespace-normal hover:bg-transparent aria-expanded:bg-transparent dark:hover:bg-transparent ${live ? "p-4" : "px-4 py-3"}`} />}
          >
            {live ? (
              <>
                <span className="block font-medium">{r.item}</span>
                {r.description ? <span className="mt-1 block">{r.description}</span> : null}
                <span className="mt-1 block text-muted-foreground">
                  {r.id} · {r.categoryLabel} · {r.shop}{r.qty != null ? ` · qty ${pkr.format(r.qty)}` : ""} · {r.priority} · opened {r.opened}{r.raisedBy ? ` by ${r.raisedBy}` : ""}
                </span>
                <span className={`mt-1 block ${tone(r)}`}>
                  {r.statusLabel}{r.assignee ? ` · ${r.assignee}` : ""}{r.vendor ? ` · ${r.vendor}` : ""}{r.due ? ` · due ${r.due}` : ""}{r.overdue ? " · overdue" : ""}{r.backlog ? " · backlog" : ""}{r.looksFixed ? " · looks fixed on the walk" : ""}{money(r.estimate)}{r.approval ? ` · cost ${r.approval}` : ""}
                </span>
              </>
            ) : (
              <>
                {r.item} <span className="text-muted-foreground">· {r.id} · {r.statusLabel} · {r.shop}{r.assignee ? ` · ${r.assignee}` : ""}{r.closed ? ` · ${r.closed}` : ""}{money(r.cost)}{r.reject ? ` · ${r.reject}` : ""}</span>
              </>
            )}
          </DialogTrigger>
        </CardContent>
      </Card>
      )}

      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="pr-8 leading-snug">{r.item}</DialogTitle>
          <DialogDescription>{r.id} · {r.categoryLabel} · {r.shop}</DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap gap-1.5">
          <Badge variant={live ? "default" : "secondary"}>{r.statusLabel}</Badge>
          <Badge variant="outline" className="capitalize">{r.priority}</Badge>
          {flags.map((f) => <Badge key={f} variant="outline">{f}</Badge>)}
        </div>

        {r.description ? <p>{r.description}</p> : null}

        <dl className="grid gap-3 sm:grid-cols-3">
          <Fact label="Opened" value={`${r.opened}${r.raisedBy ? ` by ${r.raisedBy}` : ""}${live ? ` · ${r.age} day${r.age === 1 ? "" : "s"} ago` : ""}`} />
          <Fact label="Assigned to" value={r.assignee || (live ? "Nobody yet" : "")} />
          <Fact label="Due" value={r.due} />
          <Fact label="Quantity" value={r.qty != null ? pkr.format(r.qty) : ""} />
          <Fact label="Vendor" value={r.vendor} />
          <Fact label="Estimate" value={r.estimate != null ? `Rs ${pkr.format(r.estimate)}` : ""} />
          <Fact label="Cost approval" value={[r.approval, r.approvalNote].filter(Boolean).join(" · ")} />
          <Fact label="Closed" value={r.closed} />
          <Fact label="Cost" value={r.cost != null ? `Rs ${pkr.format(r.cost)}` : ""} />
          <Fact label="Why it was closed" value={r.reject} />
          <Fact label="Photos" value={r.photos ? String(r.photos) : ""} />
          <Fact label="Daily walk" value={walk || r.walkSeen ? `seen ${r.walkSeen} time${r.walkSeen === 1 ? "" : "s"}${r.walkLast ? `, last ${r.walkLast}` : ""}${r.walkClosed ? ", closed on the walk" : ""}` : ""} />
        </dl>

        <Separator />
        <div>
          <p className="text-xs uppercase tracking-wide text-muted-foreground">History</p>
          {r.history.length ? (
            <ul className="mt-1 grid gap-1">
              {r.history.map((h, i) => (
                <li key={i}>
                  <span className="tabular-nums text-muted-foreground">{h.at}</span> · {h.action}{h.name ? ` · ${h.name}` : ""}{h.note ? ` · ${h.note}` : ""}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-1 text-muted-foreground">
              {r.id.startsWith("W-") ? "Found by the daily walk. Nobody has acted on it yet; the first action puts it in the request book under an R- number." : "Nothing recorded."}
            </p>
          )}
        </div>

        {canAct ? (
          <>
            <Separator />
            <div className="flex flex-wrap gap-2">
              {(live ? (["assign", "done", "reject", "cancel"] as const) : (["reopen"] as const)).map((m) => (
                <Button
                  key={m}
                  type="button"
                  size="sm"
                  variant={mode === m ? "default" : "outline"}
                  onClick={() => {
                    setMode(m);
                    setError("");
                  }}
                >
                  {MODES[m].button}
                </Button>
              ))}
            </div>
            {mode ? (
              <form key={mode} onSubmit={onSave} className="grid gap-3 sm:grid-cols-2">
                <p className="text-muted-foreground sm:col-span-2">{MODES[mode].help}</p>
                {mode === "assign" ? (
                  <>
                    <div className="grid gap-1.5">
                      <Label htmlFor={`${r.id}-assignee`}>Assigned to</Label>
                      <Input id={`${r.id}-assignee`} name="assignee" required maxLength={60} defaultValue={r.assignee} placeholder="Name of the person" />
                    </div>
                    <div className="grid gap-1.5">
                      <Label htmlFor={`${r.id}-due`}>Due date</Label>
                      <Input id={`${r.id}-due`} name="due" type="date" defaultValue={r.due} />
                    </div>
                  </>
                ) : null}
                {mode === "done" ? (
                  <div className="grid gap-1.5">
                    <Label htmlFor={`${r.id}-cost`}>Cost in Rs</Label>
                    <Input id={`${r.id}-cost`} name="cost" inputMode="numeric" placeholder="0" />
                  </div>
                ) : null}
                {mode === "reject" || mode === "cancel" || mode === "reopen" ? (
                  <div className="grid gap-1.5 sm:col-span-2">
                    <Label htmlFor={`${r.id}-note`}>Note{mode === "reject" ? "" : " (optional)"}</Label>
                    <Textarea id={`${r.id}-note`} name="note" required={mode === "reject"} maxLength={300} placeholder={mode === "reopen" ? "Why it is open again" : "Why it is declined or cancelled"} />
                  </div>
                ) : null}
                {error ? <Alert variant="error" className="sm:col-span-2"><AlertDescription className="text-inherit">{error}</AlertDescription></Alert> : null}
                <DialogFooter className="sm:col-span-2">
                  <Button type="button" variant="outline" onClick={() => setMode("")} disabled={pending}>Back</Button>
                  <Button type="submit" disabled={pending}>
                    {pending ? <LoaderCircle className="animate-spin" aria-hidden /> : null}
                    {pending ? "Saving…" : MODES[mode].save}
                  </Button>
                </DialogFooter>
              </form>
            ) : null}
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
