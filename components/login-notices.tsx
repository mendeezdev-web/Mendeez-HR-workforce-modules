import { Pin } from "lucide-react";
import type { PublicNotice } from "@/lib/types";
import { cn } from "@/lib/utils";

const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Karachi" });

/** The notice board on the login page; nothing at all when there is no notice. `dark` is the black brand panel. */
export function LoginNotices({ notices, dark = false, className }: { notices: PublicNotice[]; dark?: boolean; className?: string }) {
  if (!notices.length) return null;
  const soft = dark ? "text-white/60" : "text-muted-foreground";
  return (
    <section aria-label="Notice board" className={className}>
      <h2 className={cn("text-xs font-medium tracking-wide uppercase", soft)}>Notice board</h2>
      <ul className={cn("mt-3 divide-y rounded-lg border", dark ? "divide-white/15 border-white/15 bg-white/5" : "bg-card")}>
        {notices.map((n) => (
          <li key={n.id} className="p-4">
            <div className="flex items-start justify-between gap-3">
              <h3 className="min-w-0 text-sm font-medium wrap-anywhere">
                {n.pinned ? <Pin className="mr-1.5 inline size-3.5" role="img" aria-label="Pinned" /> : null}
                {n.title}
              </h3>
              <time dateTime={n.created_at} className={cn("shrink-0 text-xs leading-5", soft)}>{day(n.created_at)}</time>
            </div>
            <p className={cn("mt-1 text-sm leading-relaxed wrap-anywhere whitespace-pre-line", soft)}>{n.body}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
