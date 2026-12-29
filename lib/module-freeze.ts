// The per-module write switch of the cutover plan. A module the new dashboard does not own yet can be closed for saving:
// every screen of it still opens, but a save from it is refused with "nothing was saved", so the same record is never
// written in the new dashboard and the live one at once. The old dashboard has no such switch (checked 29 December 2026): closing it
// there means closing the site. HANDOVER.md lists which module writes where.
// Pure: no I/O. Set in NEW_APP_READONLY_MODULES (comma list), empty by default, so nothing is closed until it is chosen.

import { MODULES } from "@/lib/constants";

/**
 * Parts of a module that can be closed on their own, with the screens each one lives on. A token is a module id
 * ("outlets" closes every save in My Outlet) or one of these. The Cash and Petty cash pages write in the same book, so
 * they have one switch: "outlets:cash" closes both.
 */
export const FREEZE_AREAS: Record<string, { label: string; hrefs: string[] }> = {
  "outlets:cash": { label: "Shop cash book and petty cash", hrefs: ["/outlets/cash", "/outlets/petty"] },
};

/** The petty page's own switch, from before the two were one. Setting it closes both. */
const SAME_SWITCH: Record<string, string> = { "outlets:petty": "outlets:cash" };

const MODULE_IDS = new Set<string>(MODULES.map((m) => m.id));

/** The tokens of a NEW_APP_READONLY_MODULES value: trimmed, lower case, no blanks, no repeats. */
export function parseFrozen(value: string | undefined): string[] {
  const seen = new Set<string>();
  for (const part of (value || "").split(/[,\s]+/)) {
    const t = part.trim().toLowerCase();
    if (t) seen.add(SAME_SWITCH[t] || t);
  }
  return [...seen];
}

/** Tokens that name neither a module nor a known area. A typo here would leave a module open while looking closed. */
export function unknownFrozen(tokens: string[]): string[] {
  return tokens.filter((t) => !MODULE_IDS.has(t) && !FREEZE_AREAS[t]);
}

/** True when saving is closed for this module, or for this area of it. */
export function isFrozen(tokens: readonly string[], moduleId: string, area?: string): boolean {
  if (tokens.includes(moduleId)) return true;
  return !!area && tokens.includes(SAME_SWITCH[area] || area);
}

/** A screen path and the closed token that covers it: the whole module first, then the area. Longest area path wins. */
export function frozenOnPath(tokens: readonly string[], pathname: string): string | null {
  const area = Object.entries(FREEZE_AREAS).find(([t, a]) => tokens.includes(t) && a.hrefs.some((href) => pathname === href || pathname.startsWith(`${href}/`)));
  if (area) return area[0];
  const mod = MODULES.filter((m) => m.href !== "/" && tokens.includes(m.id) && (pathname === m.href || pathname.startsWith(`${m.href}/`)));
  if (mod.length) return mod.sort((a, b) => b.href.length - a.href.length)[0].id;
  return tokens.includes("today") && pathname === "/" ? "today" : null;
}

/** What a person sees for a closed token. */
export function frozenLabel(token: string): string {
  return FREEZE_AREAS[token]?.label || MODULES.find((m) => m.id === token)?.title || token;
}
