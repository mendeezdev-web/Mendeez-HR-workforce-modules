import type { SlipPic } from "@/lib/types";

/** Links to the pictures of a cash entry, each named by what it shows. Pictures kept in the old app are only marked. */
export function SlipLinks({ slips, oldPhotos }: { slips: SlipPic[]; oldPhotos: number }) {
  if (!slips.length) return oldPhotos ? <span className="text-muted-foreground">In the old app</span> : <>—</>;
  return (
    <>
      {slips.map((slip) => (
        <a key={slip.id} href={`/api/cash/slip?id=${encodeURIComponent(slip.id)}`} target="_blank" rel="noopener" className="block underline">
          {slips.length === 1 ? "View" : slip.of === "card" ? "Card slip" : slip.of || "View"}
        </a>
      ))}
    </>
  );
}
