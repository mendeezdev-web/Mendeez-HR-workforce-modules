"use client";

import type { WalkResult } from "@/lib/types";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";

// Reads the phone's position, then runs the action with it. Without GPS the action still runs, and the server records
// the walk as having no location.
function position(): Promise<{ lat: number | null; lng: number | null; acc: number | null }> {
  return new Promise((resolve) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) return resolve({ lat: null, lng: null, acc: null });
    const timer = setTimeout(() => resolve({ lat: null, lng: null, acc: null }), 12_000);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        clearTimeout(timer);
        resolve({ lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy });
      },
      () => {
        clearTimeout(timer);
        resolve({ lat: null, lng: null, acc: null });
      },
      { enableHighAccuracy: true, timeout: 12_000 },
    );
  });
}

export function GpsButton({
  label,
  run,
}: {
  label: string;
  run: (lat: number | null, lng: number | null, acc: number | null) => Promise<WalkResult>;
}) {
  const router = useRouter();
  const [message, setMessage] = useState("");
  const [pending, start] = useTransition();

  function go() {
    setMessage("Getting your location…");
    start(async () => {
      const { lat, lng, acc } = await position();
      const result = await run(lat, lng, acc);
      if (result.ok) {
        setMessage("Done.");
        router.refresh();
      } else {
        setMessage(result.error);
      }
    });
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button type="button" onClick={go} disabled={pending}>
        {pending ? <LoaderCircle className="animate-spin" aria-hidden /> : null}
        {label}
      </Button>
      {message ? <span className="text-sm text-muted-foreground">{message}</span> : null}
    </div>
  );
}
