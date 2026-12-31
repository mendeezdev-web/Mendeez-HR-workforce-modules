"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Bell } from "lucide-react";
import type { AlertsView } from "@/lib/types";
import { readAlertsAction, testAlertAction, turnOffAlertsAction, turnOnAlertsAction } from "@/lib/actions/alerts";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

/** Remembers on this device who turned pop-ups on, so they come back by themselves after the next sign-in. */
const ON_KEY = "mendeez-alerts";
const EVERY_MS = 60_000;

const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { timeZone: "Asia/Karachi", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const canPush = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const isIphone = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.userAgent.includes("Macintosh") && navigator.maxTouchPoints > 1);
const bytes = (key: string) => Uint8Array.from(atob(key.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

function remembered(): string {
  try {
    return localStorage.getItem(ON_KEY) || "";
  } catch {
    return "";
  }
}
function remember(email: string) {
  try {
    if (email) localStorage.setItem(ON_KEY, email);
    else localStorage.removeItem(ON_KEY);
  } catch {
    // private window: pop-ups then have to be turned on again after the next sign-in
  }
}

/** This device's push address, made with the present key. An address made with an older key cannot be used any more. */
async function subscribe(key: string): Promise<PushSubscription> {
  await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
  const reg = await navigator.serviceWorker.ready;
  const wanted = bytes(key);
  const old = await reg.pushManager.getSubscription();
  if (old) {
    const has = old.options.applicationServerKey ? new Uint8Array(old.options.applicationServerKey) : null;
    if (has && has.length === wanted.length && has.every((b, i) => b === wanted[i])) return old;
    await old.unsubscribe();
  }
  return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: wanted });
}

type Phone = "checking" | "off" | "on" | "blocked" | "iphone" | "none";
const PHONE_TEXT: Partial<Record<Phone, string>> = {
  blocked: "Pop-ups are blocked on this device. Allow notifications for this site in the browser's settings, then open this again.",
  iphone: "For pop-ups on an iPhone: tap Share, then Add to Home Screen. Open Mendeez from the Home Screen and turn them on here.",
  none: "This browser cannot show pop-ups.",
};

/** The bell at the top right: the person's own alerts, read from the database, and pop-ups on this device. */
export function AlertBell({ email }: { email: string }) {
  const [view, setView] = useState<AlertsView | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  /** the alerts that were new when the list was opened: they keep their dot while it is open */
  const [fresh, setFresh] = useState<number[]>([]);
  const [phone, setPhone] = useState<Phone>("checking");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const restoring = useRef(false);
  /** this device's address once the server knows it */
  const tied = useRef("");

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

  // Where this device stands. After a new sign-in it is tied to that sign-in again, without asking.
  const key = view?.key ?? "";
  const mine = view?.devices;
  useEffect(() => {
    if (!mine || restoring.current || (tied.current && mine.includes(tied.current))) return;
    restoring.current = true;
    void (async () => {
      try {
        if (!canPush()) return setPhone(isIphone() ? "iphone" : "none");
        if (Notification.permission === "denied") return setPhone("blocked");
        if (!key || Notification.permission !== "granted" || remembered() !== email) return setPhone("off");
        const sub = await subscribe(key);
        if (!mine.includes(sub.endpoint) && !(await turnOnAlertsAction(sub.toJSON()))) return setPhone("off");
        tied.current = sub.endpoint;
        setPhone("on");
      } catch {
        setPhone("off");
      } finally {
        restoring.current = false;
      }
    })();
  }, [mine, key, email]);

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

  async function run(work: () => Promise<string>) {
    setBusy(true);
    setNote("");
    try {
      setNote(await work());
    } catch {
      setNote("That did not work. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const turnOn = () =>
    run(async () => {
      const answer = await Notification.requestPermission();
      if (answer === "denied") setPhone("blocked");
      if (answer !== "granted") return "";
      const sub = await subscribe(key);
      if (!(await turnOnAlertsAction(sub.toJSON()))) return "This browser's pop-ups are not supported.";
      remember(email);
      tied.current = sub.endpoint;
      setPhone("on");
      await load();
      return "Pop-ups are on. Send a test to check.";
    });

  const turnOff = () =>
    run(async () => {
      const sub = await (await navigator.serviceWorker.getRegistration("/"))?.pushManager.getSubscription();
      remember("");
      tied.current = "";
      if (sub) {
        await turnOffAlertsAction(sub.endpoint);
        await sub.unsubscribe();
      }
      setPhone("off");
      await load();
      return "";
    });

  const test = () =>
    run(async () => {
      const n = await testAlertAction();
      await load();
      return n ? "Sent. It should show in a few seconds." : "The test did not reach a device. Turn pop-ups off and on again.";
    });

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
        <PopoverTitle className="border-b px-4 py-3">Alerts</PopoverTitle>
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
