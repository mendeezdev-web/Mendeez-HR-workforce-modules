// The line that says something is still being read or done: a spinner, words that change as the wait grows, and a
// count of the seconds. It all runs on CSS (globals.css, .loading-line and .loading-seconds) with no script, because a
// placeholder streamed by the server has none running in it until its numbers arrive.
import { cn } from "cn";
import { WAITING_CLASS } from "@/components/loading/events";

/** What is said later on. Each line takes over after `from` seconds and stays for `stays` seconds (0: for good). */
const LATER = {
  // a page or block being read: reloading does no harm
  read: [
    { from: 7, stays: 13, text: "Still loading. Live reports can take a little while." },
    { from: 20, stays: 40, text: "Still working. It will fill in on its own, no need to refresh." },
    { from: 60, stays: 0, text: "Taking longer than usual. You can wait, or reload the page." },
  ],
  // a save, an upload, a file check or an answer: reloading would cancel it
  work: [
    { from: 7, stays: 23, text: "Still working…" },
    { from: 30, stays: 0, text: "Still working. Please keep this page open." },
  ],
};

export function LoadingStatus({ text, kind = "read", className }: { text: string; kind?: keyof typeof LATER; className?: string }) {
  const later = LATER[kind];
  return (
    // only a page or block being read keeps the top progress bar up
    <p className={cn("flex items-center gap-2 text-sm text-muted-foreground", kind === "read" && WAITING_CLASS, className)}>
      <span className="size-4 shrink-0 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden="true" />
      <span role="status" aria-live="polite">
        <span className="loading-first" style={{ animationDelay: `${later[0].from}s` }}>{text}</span>
        {later.map((line) => (
          <span
            key={line.from}
            className={line.stays ? "loading-line" : "loading-line loading-line-last"}
            style={{ animationDelay: `${line.from}s`, animationDuration: line.stays ? `${line.stays}s` : undefined }}
          >
            {line.text}
          </span>
        ))}
      </span>
      {/* shows after 3 seconds; not announced */}
      <span className="loading-seconds" aria-hidden="true" />
    </p>
  );
}
