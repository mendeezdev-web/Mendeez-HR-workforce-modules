"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Bell } from "lucide-react";
import type { AlertsView } from "@/lib/types";
import { readAlertsAction } from "@/lib/actions/alerts";
import { PHONE_TEXT, usePhonePush } from "@/components/phone-push";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

const EVERY_MS = 60_000;

const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { timeZone: "Asia/Karachi", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** The bell at the top right: the person's own alerts, read from the database, and pop-ups on this device. */
export function AlertBell({ email }: { email: string }) {
  const [view, setView] = useState<AlertsView | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  /** the alerts that were new when the list was opened: they keep their dot while it is open */
  const [fresh, setFresh] = useState<number[]>([]);
  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/alerts", { cache: "no-store" });
      if (!res.ok) throw new Error();
      setView((await res.json()) as AlertsView);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  // Read when the page opens, every minute while it is in front, when it comes back, and when a pop-up arrives.
  useEffect(() => {
    const look = () => {
      if (document.visibilityState === "visible") void load();
    };
    const first = setTimeout(look, 0);
    const timer = setInterval(look, EVERY_MS);
    document.addEventListener("visibilitychange", look);
    navigator.serviceWorker?.addEventListener("message", look);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
      document.removeEventListener("visibilitychange", look);
      navigator.serviceWorker?.removeEventListener("message", look);
    };
  }, [load]);

  const { phone, busy, note, setNote, turnOn, turnOff, test } = usePhonePush({ email, pushKey: view?.key ?? "", devices: view?.devices, reload: load });

  function toggle(next: boolean) {
    setOpen(next);
    setNote("");
    if (!next || !view) return;
    const unread = view.alerts.filter((a) => !a.read_at).map((a) => a.id);
    setFresh(unread);
    if (!view.unread) return;
    setView({ ...view, unread: 0 });
    readAlertsAction(view.alerts[0]?.id ?? 0).then(load, () => setFailed(true));
  }

  const unread = view?.unread ?? 0;
  return (
    <Popover open={open} onOpenChange={toggle}>
      <PopoverTrigger
        render={
          <Button variant="ghost" size="icon-lg" className="relative" aria-label={unread ? `Alerts, ${unread} new` : "Alerts"}>
            <Bell className="size-5" />
            {unread ? (
              <span className="absolute top-0.5 right-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-red-600 px-1 text-[10px] leading-none font-semibold text-white" aria-hidden>
                {unread > 99 ? "99+" : unread}
              </span>
            ) : null}
          </Button>
        }
      />
      <PopoverContent align="end" className="w-[min(24rem,calc(100vw-1.5rem))] gap-0 p-0">
        <div className="flex items-center justify-between gap-3 border-b px-4 py-3">
          <PopoverTitle>Alerts</PopoverTitle>
          <Link href="/notifications" onClick={() => setOpen(false)} className="text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground">
            See all
          </Link>
        </div>
        {failed ? <p className="px-4 py-3 text-sm text-red-700 dark:text-red-400">The alerts could not be read just now.</p> : null}
        {view && !view.ready ? <p className="px-4 py-6 text-center text-muted-foreground">Alerts are not set up yet.</p> : null}
        {view?.ready && !view.alerts.length ? <p className="px-4 py-6 text-center text-muted-foreground">No alerts yet.</p> : null}
        {view?.alerts.length ? (
          <ul className="max-h-[min(26rem,60svh)] divide-y overflow-y-auto overscroll-contain">
            {view.alerts.map((a) => (
              <li key={a.id}>
                <Link href={a.url} onClick={() => setOpen(false)} className="flex gap-2.5 px-4 py-3 outline-none hover:bg-muted focus-visible:bg-muted">
                  <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", !a.read_at || fresh.includes(a.id) ? "bg-red-600" : "bg-transparent")} aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{a.title}</span>
                    <span className="line-clamp-4 text-sm break-words whitespace-pre-line text-muted-foreground">{a.body}</span>
                    <span className="mt-1 block text-xs text-muted-foreground">{when(a.at)}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : null}
        {view?.ready ? (
          <div className="flex flex-col gap-2 border-t px-4 py-3 text-sm">
            {!view.key ? <p className="text-muted-foreground">Phone pop-ups are not set up yet.</p> : null}
            {view.key && PHONE_TEXT[phone] ? <p className="text-muted-foreground">{PHONE_TEXT[phone]}</p> : null}
            {view.key && phone === "off" ? (
              <Button onClick={turnOn} disabled={busy} size="lg">
                {busy ? "Turning on" : "Turn on pop-ups on this device"}
              </Button>
            ) : null}
            {view.key && phone === "on" ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="mr-auto text-muted-foreground">Pop-ups are on here.</span>
                <Button variant="outline" size="sm" onClick={test} disabled={busy}>Send a test</Button>
                <Button variant="ghost" size="sm" onClick={turnOff} disabled={busy}>Turn off</Button>
              </div>
            ) : null}
            <p aria-live="polite" className="text-xs text-muted-foreground empty:hidden">{note}</p>
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}
