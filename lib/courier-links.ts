// Second consignment numbers. A parcel can come back from the courier under a different CN than the one GTech holds (a
// re-shipment, a return pickup, an exchange). Finance writes the link once: "GTech knows this parcel as FIRST; the
// courier calls it SECOND". Courier files that list SECOND are then matched to the GTech parcel. Pure, so the rules
// can be tested without a database.

export const COURIER_LINKS_KEY = "courier_cn_links";

export type CnLink = { cn2: string; note: string; by: string; by_name: string; at: string; prev?: { cn2: string; by: string; at: string }[] };
export type CnLinksDoc = { links: Record<string, CnLink> };

/** A CN as the matching sees it: capitals and digits only. */
export const linkCn = (v: unknown) => String(v ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");

export function linksDoc(raw: unknown): CnLinksDoc {
  const d = raw && typeof raw === "object" ? (raw as { links?: unknown }).links : null;
  const links: Record<string, CnLink> = {};
  if (d && typeof d === "object") for (const [k, v] of Object.entries(d as Record<string, CnLink>)) if (v && typeof v.cn2 === "string" && linkCn(k)) links[linkCn(k)] = v;
  return { links };
}

/** first CN -> second CN, the shape the matching reads. */
export function linkMap(doc: CnLinksDoc): Record<string, string> {
  return Object.fromEntries(Object.entries(doc.links).map(([first, l]) => [first, l.cn2]));
}

export type LinkError = "first" | "second" | "same" | "not-in-gtech" | "taken";

/**
 * Links `second` (what the courier calls it) to `first` (what GTech holds). `known` says whether GTech holds the first
 * CN. A second CN can belong to one parcel only, and a GTech CN cannot be somebody's second CN.
 */
export function setLink(
  doc: CnLinksDoc,
  input: { first: string; second: string; note: string; by: string; by_name: string; at: string },
  known: (cn: string) => boolean,
): { ok: true; doc: CnLinksDoc } | { ok: false; error: LinkError } {
  const first = linkCn(input.first);
  const second = linkCn(input.second);
  if (!/^[A-Z0-9]{5,30}$/.test(first)) return { ok: false, error: "first" };
  if (!/^[A-Z0-9]{5,30}$/.test(second)) return { ok: false, error: "second" };
  if (first === second) return { ok: false, error: "same" };
  if (!known(first)) return { ok: false, error: "not-in-gtech" };
  if (known(second)) return { ok: false, error: "taken" };
  for (const [other, l] of Object.entries(doc.links)) if (other !== first && linkCn(l.cn2) === second) return { ok: false, error: "taken" };
  const old = doc.links[first];
  const prev = old ? [...(old.prev || []), { cn2: old.cn2, by: old.by, at: old.at }].slice(-10) : undefined;
  const link: CnLink = { cn2: second, note: String(input.note || "").replace(/\s+/g, " ").trim().slice(0, 200), by: input.by, by_name: input.by_name, at: input.at, ...(prev ? { prev } : {}) };
  return { ok: true, doc: { links: { ...doc.links, [first]: link } } };
}

export function removeLink(doc: CnLinksDoc, first: string): CnLinksDoc {
  const { [linkCn(first)]: _gone, ...rest } = doc.links;
  void _gone;
  return { links: rest };
}

export const LINK_ERROR_TEXT: Record<LinkError, string> = {
  first: "Type the CN GTech holds for this parcel (5 to 30 letters and digits).",
  second: "The courier's CN is not a valid number.",
  same: "The two CNs are the same.",
  "not-in-gtech": "GTech has no e-com challan with that CN, so there is nothing to link to.",
  taken: "That CN already belongs to a parcel in GTech or to another link.",
};
