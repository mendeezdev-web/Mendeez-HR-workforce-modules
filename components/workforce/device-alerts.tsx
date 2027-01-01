"use client";

// "Notifications on this device": the same pop-ups the bell turns on, put where a person looks for them. A task given
// to you, a meeting, a shift about to start, your salary marked paid and every announcement come to the phone as a
// notification of the app once this is on.
import { useCallback, useEffect, useState } from "react";
import { BellRing } from "lucide-react";
import type { AlertsView } from "@/lib/types";
import { PHONE_TEXT, usePhonePush } from "@/components/phone-push";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

export function DeviceAlerts({ email }: { email: string }) {
  const [view, setView] = useState<AlertsView | null>(null);
  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/alerts", { cache: "no-store" });
      if (res.ok) setView((await res.json()) as AlertsView);
    } catch {
      // the card then keeps what it last knew
    }
  }, []);
  useEffect(() => {
    const first = setTimeout(() => void load(), 0);
    return () => clearTimeout(first);
  }, [load]);
  const { phone, busy, note, turnOn, turnOff, test } = usePhonePush({ email, pushKey: view?.key ?? "", devices: view?.devices, reload: load });

  return (
    <Card size="sm">
      <CardContent className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <BellRing className="size-5 flex-none text-muted-foreground" aria-hidden />
        <div className="min-w-0 flex-1 basis-60">
          <p className="font-medium">Notifications on this device</p>
          <p className="text-sm text-muted-foreground">
            {!view
              ? "Checking this device."
              : !view.ready
                ? "Alerts are not set up in the database yet."
                : !view.key
                  ? "Not set up on the server yet: it needs the ALERTS_PUSH_KEY setting. Until then alerts show in the bell and on this page only."
                  : phone === "on"
                    ? "On. New tasks, meetings, shift reminders, pay and announcements show on this device even when the app is closed."
                    : PHONE_TEXT[phone] || "Off. Turn them on to get new tasks, meetings, shift reminders, pay and announcements on this device even when the app is closed."}
          </p>
          <p aria-live="polite" className="text-xs text-muted-foreground empty:hidden">{note}</p>
        </div>
        {view?.key && phone === "off" ? <Button onClick={turnOn} disabled={busy}>{busy ? "Turning on" : "Turn on"}</Button> : null}
        {view?.key && phone === "on" ? (
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={test} disabled={busy}>Send a test</Button>
            <Button variant="ghost" size="sm" onClick={turnOff} disabled={busy}>Turn off</Button>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
