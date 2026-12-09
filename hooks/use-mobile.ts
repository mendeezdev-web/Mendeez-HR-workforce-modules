import { MOBILE_BREAKPOINT, USE_MOBILE_QUERY } from "@/lib/constants";
import * as React from "react"

// Subscribes to the viewport width through useSyncExternalStore, which is React's supported way to read a browser value
// that can change. The server render has no window, so it reports "not mobile".
function subscribe(onChange: () => void) {
  const mql = window.matchMedia(USE_MOBILE_QUERY)
  mql.addEventListener("change", onChange)
  return () => mql.removeEventListener("change", onChange)
}

function getSnapshot() {
  return window.innerWidth < MOBILE_BREAKPOINT
}

function getServerSnapshot() {
  return false
}

export function useIsMobile() {
  return React.useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
}
