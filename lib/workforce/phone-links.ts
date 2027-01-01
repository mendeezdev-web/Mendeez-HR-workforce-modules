// The links between the website and the Android app, pure and safe for a page to load (lib/workforce/phone.ts has the
// key's hash, which only the server needs).
import { WF_APP } from "@/lib/constants";

/** The link that hands a phone its key. Only the Android app opens it: a browser does not know the address. */
export function connectLink(token: string, who: string): string {
  return `${WF_APP.scheme}://${WF_APP.host}?token=${encodeURIComponent(token)}&who=${encodeURIComponent(who)}`;
}

/** True when a page was opened by the Android app: Chrome gives the app's name as where the visit came from. */
export function fromApp(referrer: string | null | undefined): boolean {
  return String(referrer || "").startsWith(`android-app://${WF_APP.package}`);
}
