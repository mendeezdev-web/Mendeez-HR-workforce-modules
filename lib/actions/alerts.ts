"use server";

// The bell: what a person does with their own alerts and their own phones. Every save here is the person's own.
import { cookies, headers } from "next/headers";
import { SESSION_COOKIE } from "@/lib/constants";
import { requireUser } from "@/lib/session";
import { readSessionId } from "@/lib/services/auth";
import { hasBell, markRead, removeDevice, saveDevice, sendAlert } from "@/lib/services/alerts";

export async function readAlertsAction(lastId: number): Promise<void> {
  const email = await requireUser({ own: true });
  if (Number.isSafeInteger(lastId) && lastId > 0) await markRead(email, lastId);
}

/** Turns pop-ups on for this device. False when the browser gave an address we do not send to. */
export async function turnOnAlertsAction(device: unknown): Promise<boolean> {
  const email = await requireUser({ own: true });
  if (!hasBell(email)) return false;
  const sid = readSessionId((await cookies()).get(SESSION_COOKIE)?.value) || "";
  return saveDevice(email, sid, device, (await headers()).get("user-agent") || "");
}

export async function turnOffAlertsAction(endpoint: string): Promise<void> {
  const email = await requireUser({ own: true });
  await removeDevice(email, String(endpoint));
}

/** A test to the person themselves. Gives the number of devices it reached. */
export async function testAlertAction(): Promise<number> {
  const email = await requireUser({ own: true });
  if (!hasBell(email)) return 0;
  return sendAlert("Test alert", "If you can read this, alerts work on this device.", { priority: "high" }, [email]);
}
