// Runs in the browser. Next calls this at the start of every page change (a link, router.push, Back and Forward).
// It only says that one started; components/loading/route-progress.tsx draws the bar.
import { NAV_START } from "@/components/loading/events";

export function onRouterTransitionStart(url: string) {
  // Sent a tick later: this can run inside React's navigation transition, where a state change made in response
  // would wait for the new page, which is exactly the wait the bar is there to cover.
  setTimeout(() => window.dispatchEvent(new CustomEvent(NAV_START, { detail: url })), 0);
}
