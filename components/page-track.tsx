"use client";

import { Suspense, useEffect } from "react";
import { usePathname, useSearchParams } from "next/navigation";

/** Sends one step to /api/track without holding up the page. sendBeacon survives the tab closing; fetch is the fallback. */
function send(path: string, leave = false) {
  const body = JSON.stringify({ path, leave });
  try {
    if (navigator.sendBeacon?.("/api/track", new Blob([body], { type: "application/json" }))) return;
  } catch {
    // fall through to fetch
  }
  void fetch("/api/track", { method: "POST", body, headers: { "Content-Type": "application/json" }, keepalive: true }).catch(() => {});
}

function Track() {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const here = search ? `${pathname}?${search}` : pathname;

  // A step each time the page or its tab changes. The server keeps only the path and the tab/shop params.
  useEffect(() => {
    send(here);
  }, [here]);

  // Hiding the tab (switching apps, locking the phone, closing) ends the time on this page; coming back starts it again.
  useEffect(() => {
    const onVis = () => send(here, document.visibilityState === "hidden");
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [here]);

  return null;
}

/**
 * The journey on Users > person and My profile: which pages a signed-in person opened, in order, and for how long.
 * Mounted once in the root layout, only for signed-in people.
 */
export function PageTrack() {
  return (
    <Suspense fallback={null}>
      <Track />
    </Suspense>
  );
}
