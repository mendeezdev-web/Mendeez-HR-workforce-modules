"use client";

// Reads this phone's location during the person's own shift, and only then. Mounted once in the root layout while the
// company's location switch is on. It first asks the server "should I be reading now?" (lib/actions/workforce.ts
// pingAction): the answer is yes only for a person who agreed, has a shift, and whose shift (or its run-up) is running.
// Then it sends one reading every few minutes, while this page is open and in front. A browser cannot read a location
// once the app is closed or the phone is locked, so there is nothing here that runs in the background.
// While it is reading, a small mark on the screen says so.
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { MapPin } from "lucide-react";
import { pingAction } from "@/lib/actions/workforce";

function position(): Promise<{ lat: number; lng: number; acc: number } | null> {
  return new Promise((resolve) => {
    if (!("geolocation" in navigator)) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 60_000 },
    );
  });
}

export function ShiftTracker() {
  const [on, setOn] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const dueAt = useRef(0);
  const busy = useRef(false);

  useEffect(() => {
    let gone = false;
    const plan = (waitMs: number) => {
      clearTimeout(timer.current);
      // 0 means: nothing to read for this person today; the next full page load asks again
      dueAt.current = waitMs > 0 ? Date.now() + waitMs : Infinity;
      if (waitMs > 0) timer.current = setTimeout(tick, waitMs);
    };
    const tick = async () => {
      if (gone || busy.current) return;
      // a hidden page waits: the reading is taken when the person comes back to it
      if (document.visibilityState !== "visible") return;
      busy.current = true;
      try {
        let answer = await pingAction(null);
        if (answer.track) answer = await pingAction(await position());
        if (gone) return;
        setOn(answer.track);
        plan(answer.waitMs);
      } catch {
        // offline, or the session ended: try again in a while without troubling the person
        if (!gone) plan(5 * 60_000);
      } finally {
        busy.current = false;
      }
    };
    const onVisible = () => {
      if (document.visibilityState === "visible" && Date.now() >= dueAt.current) void tick();
    };
    document.addEventListener("visibilitychange", onVisible);
    void tick();
    return () => {
      gone = true;
      clearTimeout(timer.current);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  if (!on) return null;
  return (
    <Link
      href="/my#location"
      title="Your location is being read during your shift. Open My workspace to see what is kept, or to stop it."
      className="fixed right-3 bottom-[calc(4.25rem+env(safe-area-inset-bottom))] z-30 md:bottom-3 flex items-center gap-1.5 rounded-full bg-background/95 px-2.5 py-1 text-xs font-medium text-foreground shadow-sm ring-1 ring-foreground/15 backdrop-blur print:hidden"
    >
      <MapPin className="size-3.5 text-emerald-600" aria-hidden />
      Shift location on
    </Link>
  );
}
