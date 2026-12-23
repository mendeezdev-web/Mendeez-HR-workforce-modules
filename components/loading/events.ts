// What the top progress bar listens to. It lives under components/ (not lib/) on purpose: any change under lib/
// discards the saved feeds on the next deploy (next.config.ts).

/**
 * A page change has started. `detail` is the address being opened; no detail means a whole new document is coming
 * (a Search or Show form), which is a wait even when the address stays the same.
 */
export const NAV_START = "mendeez:nav-start";
/** A page change that will never arrive (a file download from a form) is given up. */
export const NAV_END = "mendeez:nav-end";

/** Marks a page or block placeholder that is still waiting for its numbers. The bar stays up while one is on screen. */
export const WAITING_CLASS = "loading-waiting";
