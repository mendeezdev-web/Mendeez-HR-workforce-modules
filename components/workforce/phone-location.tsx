"use client";

import { useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { connectPhoneAction, disconnectPhoneAction } from "@/lib/actions/workforce";
import { wfError } from "@/lib/workforce/notices";
import { fromApp } from "@/lib/workforce/phone-links";

const FLAG = "mendeez-android-app";

/** True on a phone where this site runs inside the Android app. Chrome says so on the app's first page; it is remembered after that. */
function inApp(): boolean {
  try {
    if (fromApp(document.referrer)) localStorage.setItem(FLAG, "1");
    return localStorage.getItem(FLAG) === "1";
  } catch {
    return false;
  }
}

const never = () => () => {};

/**
 * Shift location with the Android app closed: the second agreement, and the button that hands this phone its key.
 * Drawn only inside the Android app, and only for a person who gave the first agreement. `since` is when this person
 * turned it on, "" when they have not.
 */
export function PhoneLocation({ since, every }: { since: string; every: number }) {
  const app = useSyncExternalStore(never, inApp, () => false);
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // the link that hands the app its key, kept so the person can press it if the phone did not open the app by itself
  const [link, setLink] = useState("");
  if (!app) return null;

  async function turnOn() {
    setBusy(true);
    setError("");
    const out = await connectPhoneAction(agree).catch(() => ({ e: "save" }));
    setBusy(false);
    if ("url" in out) {
      setLink(out.url);
      window.location.href = out.url;
    } else setError(wfError(out.e) || wfError("save"));
  }

  return (
    <div className="grid gap-3 rounded-lg border p-3">
      <p className="font-medium">With the app closed</p>
      {since ? (
        <>
          <p className="text-sm text-muted-foreground">
            Turned on for your phone. During your shift the app reads your location about every 15 minutes, also when it is closed. Outside your shift it reads nothing.
            If Android did not let you allow location &ldquo;all the time&rdquo;, nothing is read with the app closed: turn this off and on again to be asked once more.
          </p>
          <form action={disconnectPhoneAction}>
            <Button type="submit" variant="outline" size="sm">Turn off for the closed app</Button>
          </form>
          <p className="text-xs text-muted-foreground">After you turn it off, the app on your phone stops by itself within 15 minutes.</p>
        </>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            As it is, your location is read only while this app is open (every {every} minutes). If you turn this on, the app also reads it about every 15 minutes while it is closed, during your shift only: it first asks the server whether your shift is running, and reads nothing when it is not.
            Android will ask you to allow location &ldquo;all the time&rdquo;. You can turn this off here at any time.
          </p>
          <Label className="flex items-start gap-2 leading-normal font-normal">
            <Checkbox checked={agree} onCheckedChange={(v) => setAgree(v === true)} className="mt-0.5" />
            <span>I agree to my location being read during my shifts while the app is closed.</span>
          </Label>
          <Button type="button" className="w-fit" disabled={!agree || busy} onClick={turnOn}>{busy ? "Turning on…" : "Turn on for this phone"}</Button>
          {link ? (
            <p className="text-sm">
              If the app did not open by itself, <a href={link} className="font-medium underline underline-offset-4">press here to finish on your phone</a>.
            </p>
          ) : null}
          {error ? <p role="alert" className="text-sm text-red-700 dark:text-red-400">{error}</p> : null}
        </>
      )}
    </div>
  );
}
