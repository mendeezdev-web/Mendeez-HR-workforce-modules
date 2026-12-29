"use client";

import type { PublicKeyCredentialCreationOptionsJSON, PublicKeyCredentialRequestOptionsJSON } from "@simplewebauthn/browser";
import { browserSupportsWebAuthn, platformAuthenticatorIsAvailable, startAuthentication, startRegistration } from "@simplewebauthn/browser";
import { Fingerprint, LoaderCircle, MapPin } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { attendanceMarkAction, attendanceOptionsAction, passkeyAddOptionsAction, passkeyAddSaveAction } from "@/lib/actions/staff";

type Fix = { lat: number; lng: number; acc: number; at: number };

// Options are fetched ahead, so the fingerprint / Face ID prompt opens the moment the button is pressed: some phones
// (iPhone Safari) only allow it straight after a tap. They are fetched again when they are older than this.
const OPTIONS_MAX_AGE_MS = 4 * 60_000;
const FIX_MAX_AGE_MS = 60_000;

function now() {
  return Date.now();
}

/** The phone's name, from the browser's own description, for the list of added phones. */
function deviceName(): string {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return "iPhone";
  if (/iPad/.test(ua)) return "iPad";
  const android = ua.match(/Android [\d.]+; ([^;)]+)/);
  if (android) return android[1].replace(/ Build.*/, "").trim().slice(0, 60) || "Android phone";
  if (/Android/.test(ua)) return "Android phone";
  if (/Mac OS X/.test(ua)) return "Mac";
  if (/Windows/.test(ua)) return "Windows computer";
  return "Phone";
}

/** A plain reason for the errors the fingerprint / Face ID prompt can give. */
function promptError(e: unknown): string {
  const name = e instanceof Error ? e.name : "";
  if (name === "NotAllowedError" || name === "AbortError") return "Cancelled, or the phone did not confirm it was you. Try again.";
  if (name === "InvalidStateError") return "This phone is already added.";
  if (name === "SecurityError") return "This address cannot use fingerprint / Face ID. Open the app from its normal address.";
  return "The phone could not confirm it was you. Try again.";
}

export function CheckIn({
  keys,
  phone,
  checkedIn,
  ready,
}: {
  /** How many phones this person has added. */
  keys: number;
  /** Whether one of them may check in: "waiting" for HR, "pick" when HR must choose between several. */
  phone: "none" | "waiting" | "pick" | "ok";
  /** Today's open check-in, if any: where and when (HH:mm). */
  checkedIn: { place: string; time: string } | null;
  /** False until the attendance table exists. */
  ready: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [support, setSupport] = useState<"checking" | "yes" | "no-webauthn" | "no-platform">("checking");
  const [fix, setFix] = useState<Fix | null>(null);
  const [gpsError, setGpsError] = useState("");
  const fixRef = useRef<Fix | null>(null);
  const authRef = useRef<{ options: PublicKeyCredentialRequestOptionsJSON; at: number } | null>(null);
  const addRef = useRef<{ options: PublicKeyCredentialCreationOptionsJSON; at: number } | null>(null);

  // Can this phone do fingerprint / Face ID at all?
  useEffect(() => {
    let live = true;
    (async () => {
      if (!browserSupportsWebAuthn()) return live && setSupport("no-webauthn");
      const platform = await platformAuthenticatorIsAvailable().catch(() => false);
      if (live) setSupport(platform ? "yes" : "no-platform");
    })();
    return () => {
      live = false;
    };
  }, []);

  // Location: watched while the tab is open, so the reading is ready (and shown) before the button is pressed.
  useEffect(() => {
    // No geolocation at all is shown from `support` below, not set here.
    if (!ready || !navigator.geolocation) return;
    const id = navigator.geolocation.watchPosition(
      (p) => {
        const next = { lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy, at: now() };
        fixRef.current = next;
        setFix(next);
        setGpsError("");
      },
      (err) => setGpsError(err.code === err.PERMISSION_DENIED ? "Location is blocked. Allow location for this site in your browser settings." : "Waiting for your location…"),
      { enableHighAccuracy: true, maximumAge: 10_000, timeout: 20_000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, [ready]);

  // Fetch the prompt options ahead of the tap.
  useEffect(() => {
    if (support !== "yes") return;
    (async () => {
      if (phone === "ok" && ready) {
        const r = await attendanceOptionsAction();
        if (r.ok) authRef.current = { options: r.options, at: now() };
      }
      if (keys < 3) {
        const r = await passkeyAddOptionsAction();
        if (r.ok) addRef.current = { options: r.options, at: now() };
      }
    })().catch(() => undefined);
  }, [support, keys, phone, ready]);

  async function waitForFix(): Promise<Fix | null> {
    for (let i = 0; i < 20; i++) {
      const f = fixRef.current;
      if (f && now() - f.at < FIX_MAX_AGE_MS) return f;
      await new Promise((r) => setTimeout(r, 500));
    }
    return null;
  }

  function addPhone() {
    setMessage(null);
    start(async () => {
      let options = addRef.current && now() - addRef.current.at < OPTIONS_MAX_AGE_MS ? addRef.current.options : null;
      addRef.current = null;
      if (!options) {
        const r = await passkeyAddOptionsAction();
        if (!r.ok) return setMessage({ ok: false, text: r.message });
        options = r.options;
      }
      let response;
      try {
        response = await startRegistration({ optionsJSON: options });
      } catch (e) {
        return setMessage({ ok: false, text: promptError(e) });
      }
      const saved = await passkeyAddSaveAction(response, deviceName());
      setMessage({ ok: saved.ok, text: saved.message });
      if (saved.ok) router.refresh();
    });
  }

  function mark(kind: "in" | "out") {
    setMessage(null);
    start(async () => {
      let options = authRef.current && now() - authRef.current.at < OPTIONS_MAX_AGE_MS ? authRef.current.options : null;
      authRef.current = null;
      if (!options) {
        const r = await attendanceOptionsAction();
        if (!r.ok) return setMessage({ ok: false, text: r.message });
        options = r.options;
      }
      let response;
      try {
        response = await startAuthentication({ optionsJSON: options });
      } catch (e) {
        return setMessage({ ok: false, text: promptError(e) });
      }
      const f = await waitForFix();
      if (!f) return setMessage({ ok: false, text: "Your location did not come through. Turn on location and try again." });
      const result = await attendanceMarkAction({ kind, response, lat: f.lat, lng: f.lng, acc: f.acc });
      setMessage({ ok: result.ok, text: result.message });
      router.refresh();
    });
  }

  if (!ready) {
    return <p className="text-sm text-muted-foreground">Check-in is not switched on yet. HR needs to finish the setup.</p>;
  }
  if (support === "no-webauthn") {
    return <p className="text-sm text-muted-foreground">This browser cannot use fingerprint or Face ID. Open the app in Chrome (Android) or Safari (iPhone).</p>;
  }

  const fresh = fix && now() - fix.at < FIX_MAX_AGE_MS;
  const noGps = typeof navigator !== "undefined" && !navigator.geolocation;
  // still waiting for a reading: the icon spins until one arrives or the location is refused
  const locating = !noGps && (gpsError ? gpsError.startsWith("Waiting") : !fresh);

  return (
    <div className="grid gap-4">
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        {locating ? <LoaderCircle className="size-4 shrink-0 animate-spin" aria-hidden /> : <MapPin className="size-4 shrink-0" aria-hidden />}
        {noGps ? "This browser cannot share your location." : gpsError ? gpsError : fresh ? `Location ready (accurate to about ${Math.round(fix.acc)} m)` : "Getting your location…"}
      </p>

      {phone === "waiting" ? <p className="text-sm">Your phone is waiting for HR to approve it. After that you can check in with it.</p> : null}
      {phone === "pick" ? <p className="text-sm">You have added more than one phone and only one can check in. Ask HR to approve the one you keep.</p> : null}
      {phone === "none" ? (
        <div className="grid gap-2">
          <p className="text-sm">
            First, add this phone. Your phone asks for your fingerprint or face. HR then approves it, and after that you check in and out with it.
          </p>
          {support === "no-platform" ? (
            <p className="text-sm text-muted-foreground">This phone has no fingerprint or Face ID set up. Set one up in the phone&apos;s settings first.</p>
          ) : null}
          <Button type="button" size="lg" onClick={addPhone} disabled={pending || support !== "yes"} className="h-12 w-full sm:w-fit">
            {pending ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : <Fingerprint className="size-4" aria-hidden />}
            Add this phone
          </Button>
        </div>
      ) : (
        <div className="grid gap-3 sm:flex sm:flex-wrap">
          {phone !== "ok" ? null : checkedIn ? (
            <Button type="button" size="lg" variant="outline" onClick={() => mark("out")} disabled={pending} className="h-14 text-base">
              {pending ? <LoaderCircle className="size-5 animate-spin" aria-hidden /> : <Fingerprint className="size-5" aria-hidden />}
              Check out
            </Button>
          ) : (
            <Button type="button" size="lg" onClick={() => mark("in")} disabled={pending} className="h-14 text-base">
              {pending ? <LoaderCircle className="size-5 animate-spin" aria-hidden /> : <Fingerprint className="size-5" aria-hidden />}
              Check in
            </Button>
          )}
          {keys < 3 && support === "yes" ? (
            <Button type="button" variant="ghost" onClick={addPhone} disabled={pending} className="h-14">
              {phone === "ok" ? "Change to this phone" : "Add this phone instead"}
            </Button>
          ) : null}
        </div>
      )}

      {checkedIn ? (
        <p className="text-sm">
          Checked in at <span className="font-medium">{checkedIn.place}</span> since {checkedIn.time}.
        </p>
      ) : null}

      {message ? (
        <Alert variant={message.ok ? "success" : "error"} role="status" className="p-3">
          <AlertDescription className="text-inherit">{message.text}</AlertDescription>
        </Alert>
      ) : null}
    </div>
  );
}
