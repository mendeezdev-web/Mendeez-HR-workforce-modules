"use client";

// The thin bar across the top of the screen. It answers every click at once, so a page, a tab or a filter that takes
// a while never looks stuck: it runs from the moment a page change starts until the new address is shown, and on
// while any loading placeholder (PageLoading, BlockLoading) is still waiting for its numbers.
import { Suspense, useEffect, useState, useSyncExternalStore } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { NAV_END, NAV_START, WAITING_CLASS } from "@/components/loading/events";

/** A page change is given up on after this long, so the bar cannot run for ever. */
const GIVE_UP_MS = 120_000;
/** A page change hands over to its loading screen within a moment; the bar waits this long before it calls it over. */
const SETTLE_MS = 150;

function address(path: string, search: string) {
  const query = new URLSearchParams(search).toString();
  return query ? `${path}?${query}` : path;
}

// Whether a placeholder is on screen is read from the page itself: one streamed by the server runs no script of its
// own until its numbers arrive, so it cannot report itself.
function watchPlaceholders(listener: () => void) {
  const observer = new MutationObserver(listener);
  observer.observe(document.body, { childList: true, subtree: true });
  return () => observer.disconnect();
}
const placeholderShown = () => document.getElementsByClassName(WAITING_CLASS).length > 0;

function Bar() {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const here = address(pathname, search);
  const waiting = useSyncExternalStore(watchPlaceholders, placeholderShown, () => false);

  // The address a page change started from. It is over as soon as the address shown is another one.
  const [from, setFrom] = useState<string | null>(null);
  if (from !== null && from !== here) setFrom(null);
  const navigating = from === here;
  const active = navigating || waiting;

  // `shown` follows `active`, but goes off only after a short pause. Each new run restarts the bar from the left.
  const [shown, setShown] = useState(false);
  const [run, setRun] = useState(0);
  if (active && !shown) {
    setShown(true);
    setRun(run + 1);
  }
  useEffect(() => {
    if (active || !shown) return;
    const settle = setTimeout(() => setShown(false), SETTLE_MS);
    return () => clearTimeout(settle);
  }, [active, shown]);

  useEffect(() => {
    const start = (event: Event) => {
      const detail: unknown = (event as CustomEvent).detail;
      if (typeof detail !== "string") return setFrom(here);
      const url = new URL(detail, window.location.href);
      // Going to the address already shown (the current page's link) changes nothing, and it gives up any page change
      // still on its way, so the bar must stop.
      setFrom(address(url.pathname, url.search) !== here ? here : null);
    };
    const end = () => setFrom(null);
    window.addEventListener(NAV_START, start);
    window.addEventListener(NAV_END, end);
    return () => {
      window.removeEventListener(NAV_START, start);
      window.removeEventListener(NAV_END, end);
    };
  }, [here]);

  // While the next page is on its way the old one is dimmed (globals.css, [data-navigating]).
  useEffect(() => {
    if (!navigating) return;
    const root = document.documentElement;
    root.dataset.navigating = "";
    const giveUp = setTimeout(() => setFrom(null), GIVE_UP_MS);
    return () => {
      delete root.dataset.navigating;
      clearTimeout(giveUp);
    };
  }, [navigating]);

  if (!run) return null;
  return <div key={run} aria-hidden="true" className={shown ? "route-progress" : "route-progress route-progress-done"} />;
}

export function RouteProgress() {
  // useSearchParams needs its own boundary, or every page would be drawn in the browser only.
  return (
    <Suspense fallback={null}>
      <Bar />
    </Suspense>
  );
}
