import Link from "next/link";
import { TIEOUT_PAGE } from "@/lib/constants";
import { checkLine } from "@/lib/finance/tie-out";
import { loadTieReport } from "@/lib/live/tie-out";
import { Alert, AlertDescription } from "@/components/ui/alert";

// The tie-out on Finance today. Render both inside <Suspense>: the checks may wait on a feed.

/** The red strip: only when two screens that were read together do not agree. */
export async function TieoutStrip() {
  const red = (await loadTieReport()).checks.filter((c) => c.status === "red");
  if (!red.length) return null;
  return (
    <Alert variant="error" className="mt-3 text-red-800">
      <AlertDescription className="text-inherit">
        <p className="font-medium">{red.length === 1 ? "Two screens do not agree" : `Screens do not agree on ${red.length} checks`}</p>
        <ul className="mt-1 list-disc pl-5">
          {red.map((c) => (
            <li key={c.id}>{checkLine(c)}</li>
          ))}
        </ul>
        <p className="mt-1 text-xs">
          One of the two is wrong until they agree. <Link href={TIEOUT_PAGE}>Open Tie-out</Link>
        </p>
      </AlertDescription>
    </Alert>
  );
}

/** The quieter part, lower on the page: how many checks agree, and the ones read at different times. */
export async function TieoutDetail() {
  const { checks } = await loadTieReport();
  const amber = checks.filter((c) => c.status === "amber");
  const count = (s: string) => checks.filter((c) => c.status === s).length;
  return (
    <div className="mt-4 text-sm">
      <p>
        Tie-out, the same sales on two screens: <span className="text-emerald-700">{count("ok")} agree</span> · <span className="text-amber-700">{amber.length} read at different times</span> ·{" "}
        <span className="text-red-700">{count("red")} do not agree</span> · <span className="text-muted-foreground">{count("skipped")} not compared</span> ·{" "}
        <Link href={TIEOUT_PAGE} className="underline">open Tie-out</Link>
      </p>
      {amber.length ? (
        <Alert variant="warning" className="mt-2">
          <AlertDescription className="text-inherit">
            <ul className="list-disc pl-5">
              {amber.map((c) => (
                <li key={c.id}>{checkLine(c)} {c.note}</li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      ) : null}
    </div>
  );
}
