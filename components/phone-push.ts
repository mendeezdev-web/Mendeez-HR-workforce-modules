"use client";

// Pop-ups on this device (the app's notifications on a phone or a computer): whether they are on, and turning them on
// and off. Used by the bell (components/alert-bell.tsx) and by the card on Notifications and My workspace
// (components/workforce/device-alerts.tsx), so both always say the same thing about the device.
import { useEffect, useRef, useState } from "react";
import { testAlertAction, turnOffAlertsAction, turnOnAlertsAction } from "@/lib/actions/alerts";

/** Remembers on this device who turned pop-ups on, so they come back by themselves after the next sign-in. */
const ON_KEY = "mendeez-alerts";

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

export type Phone = "checking" | "off" | "on" | "blocked" | "iphone" | "none";
export const PHONE_TEXT: Partial<Record<Phone, string>> = {
  blocked: "Pop-ups are blocked on this device. Allow notifications for this site in the browser's settings, then open this again.",
  iphone: "For pop-ups on an iPhone: tap Share, then Add to Home Screen. Open Mendeez from the Home Screen and turn them on here.",
  none: "This browser cannot show pop-ups.",
};

/**
 * `pushKey` and `devices` come from /api/alerts (the server's public key, and the addresses this sign-in already has);
 * `devices` is undefined until that answer is in. `reload` reads /api/alerts again after a change.
 */
export function usePhonePush({ email, pushKey, devices, reload }: { email: string; pushKey: string; devices: string[] | undefined; reload: () => Promise<void> }) {
  const [phone, setPhone] = useState<Phone>("checking");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const restoring = useRef(false);
  /** this device's address once the server knows it */
  const tied = useRef("");

  // Where this device stands. After a new sign-in it is tied to that sign-in again, without asking.
  useEffect(() => {
    if (!devices || restoring.current || (tied.current && devices.includes(tied.current))) return;
    restoring.current = true;
    void (async () => {
      try {
        if (!canPush()) return setPhone(isIphone() ? "iphone" : "none");
        if (Notification.permission === "denied") return setPhone("blocked");
        if (!pushKey || Notification.permission !== "granted" || remembered() !== email) return setPhone("off");
        const sub = await subscribe(pushKey);
        if (!devices.includes(sub.endpoint) && !(await turnOnAlertsAction(sub.toJSON()))) return setPhone("off");
        tied.current = sub.endpoint;
        setPhone("on");
      } catch {
        setPhone("off");
      } finally {
        restoring.current = false;
      }
    })();
  }, [devices, pushKey, email]);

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
      const sub = await subscribe(pushKey);
      if (!(await turnOnAlertsAction(sub.toJSON()))) return "This browser's pop-ups are not supported.";
      remember(email);
      tied.current = sub.endpoint;
      setPhone("on");
      await reload();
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
      await reload();
      return "";
    });

  const test = () =>
    run(async () => {
      const n = await testAlertAction();
      await reload();
      return n ? "Sent. It should show in a few seconds." : "The test did not reach a device. Turn pop-ups off and on again.";
    });

  return { phone, busy, note, setNote, turnOn, turnOff, test };
}
