import { Pin } from "lucide-react";
import type { PublicNotice } from "@/lib/types";
import { cn } from "@/lib/utils";

const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Karachi" });

// Fixed paper colours: the theme's own shades swap in dark mode, and a sticky note should not.
const PAPER = ["bg-[#fef08a] -rotate-1", "bg-[#fbcfe8] rotate-1", "bg-[#bae6fd] -rotate-1"];

/** The notice board on the login page, as sticky notes. Hidden only when the notices could not be read (null). `dark` is the black brand panel. */
export function LoginNotices({ notices, dark = false, className }: { notices: PublicNotice[] | null; dark?: boolean; className?: string }) {
  if (!notices) return null;
  return (
    <section aria-label="Notice board" className={className}>
      <h2 className="flex items-center gap-2 font-heading text-xl font-semibold tracking-tight">
        <Pin className="size-5" aria-hidden />
        Notice board
      </h2>
      {notices.length ? (
        <ul className={cn("mt-6 grid items-start gap-x-5 gap-y-7", notices.length > 1 && "sm:grid-cols-2")}>
          {notices.map((n, i) => (
            <li key={n.id} className={cn("relative min-h-32 rounded-xs px-4 pt-6 pb-4 text-neutral-900 shadow-lg shadow-black/30", PAPER[i % PAPER.length])}>
              {n.pinned ? (
                <Pin className="absolute -top-3 left-1/2 size-6 -translate-x-1/2 fill-red-600 text-red-800" role="img" aria-label="Pinned" />
              ) : (
                <span className="absolute -top-2.5 left-1/2 h-5 w-16 -translate-x-1/2 -rotate-2 bg-[#e7e5e4]/80 shadow-sm" aria-hidden />
              )}
              <h3 className="text-sm font-semibold wrap-anywhere">{n.title}</h3>
              <p className="mt-1.5 text-sm leading-snug wrap-anywhere whitespace-pre-line text-neutral-800">{n.body}</p>
              <time dateTime={n.created_at} className="mt-3 block text-xs text-neutral-700">{day(n.created_at)}</time>
            </li>
          ))}
        </ul>
      ) : (
        <p className={cn("mt-3 text-sm", dark ? "text-white/60" : "text-muted-foreground")}>No notices right now.</p>
      )}
    </section>
  );
}
