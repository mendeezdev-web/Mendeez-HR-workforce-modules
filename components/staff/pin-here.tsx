"use client";

import { LoaderCircle, MapPin } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";

const READING = "Reading your location…";

/** Fills the lat / lng inputs of its form from this device's GPS: stand inside the office and press it. */
export function PinHere({ latId, lngId }: { latId: string; lngId: string }) {
  const [note, setNote] = useState("");

  function read() {
    if (!navigator.geolocation) return setNote("This browser cannot share its location.");
    setNote(READING);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        const lat = document.getElementById(latId) as HTMLInputElement | null;
        const lng = document.getElementById(lngId) as HTMLInputElement | null;
        if (lat) lat.value = p.coords.latitude.toFixed(6);
        if (lng) lng.value = p.coords.longitude.toFixed(6);
        setNote(`Filled in, accurate to about ${Math.round(p.coords.accuracy)} m.${p.coords.accuracy > 100 ? " That is rough: try again near a window." : ""}`);
      },
      (err) => setNote(err.code === err.PERMISSION_DENIED ? "Location is blocked for this site." : "Could not read the location. Try again."),
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 0 },
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button type="button" variant="outline" size="sm" onClick={read}>
        {note === READING ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : <MapPin className="size-4" aria-hidden />}
        Use where I am now
      </Button>
      {note ? <span className="text-xs text-muted-foreground">{note}</span> : null}
    </div>
  );
}
