"use client";

import { useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

// Chrome on Android hands the page this event when the app can be installed; calling prompt() shows its install sheet.
type InstallEvent = Event & { prompt: () => Promise<void> };
type Kind = "none" | "prompt" | "ios" | "menu";

let saved: InstallEvent | null = null;
let installed = false;

function subscribe(changed: () => void) {
  const onPrompt = (e: Event) => {
    e.preventDefault();
    saved = e as InstallEvent;
    changed();
  };
  const onInstalled = () => {
    saved = null;
    installed = true;
    changed();
  };
  window.addEventListener("beforeinstallprompt", onPrompt);
  window.addEventListener("appinstalled", onInstalled);
  return () => {
    window.removeEventListener("beforeinstallprompt", onPrompt);
    window.removeEventListener("appinstalled", onInstalled);
  };
}

/** What this device can be offered: nothing when it already runs as the app, or on a computer that gave no install event. */
function kind(): Kind {
  const asApp = window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
  if (installed || asApp) return "none";
  if (saved) return "prompt";
  if (/iphone|ipad|ipod/i.test(navigator.userAgent)) return "ios";
  return /android/i.test(navigator.userAgent) ? "menu" : "none";
}

/** A card that puts Mendeez on the phone's Home Screen as an app. Shows nothing once it is there. */
export function InstallApp({ className }: { className?: string }) {
  const what = useSyncExternalStore<Kind>(subscribe, kind, () => "none");
  if (what === "none") return null;
  return (
    <Card className={className}>
      <CardContent className="grid gap-2 text-sm">
        <p className="font-medium">Put Mendeez on your phone as an app</p>
        {what === "prompt" ? (
          <>
            <p className="text-muted-foreground">It gets its own icon, opens without the browser bar, and can show alerts.</p>
            <Button type="button" className="w-fit" onClick={() => void saved?.prompt()}>Install the app</Button>
          </>
        ) : what === "ios" ? (
          <p className="text-muted-foreground">In Safari, press the Share button, then &ldquo;Add to Home Screen&rdquo;. Open Mendeez from the new icon: an iPhone only shows alerts for an app added this way.</p>
        ) : (
          <p className="text-muted-foreground">Open the browser&apos;s menu (the three dots) and press &ldquo;Install app&rdquo; or &ldquo;Add to Home screen&rdquo;. Then open Mendeez from the new icon.</p>
        )}
      </CardContent>
    </Card>
  );
}
