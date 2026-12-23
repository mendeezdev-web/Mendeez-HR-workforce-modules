import { getFeedHealth } from "@/lib/live/feed-health-live";
import { Alert, AlertDescription } from "@/components/ui/alert";

// The feed status strip: red when a live feed failed or is stale, otherwise a quiet line (or nothing, with quiet off).
// Render it inside <Suspense>: the check may wait on a feed query.
export async function FeedStrip({ quiet = false }: { quiet?: boolean }) {
  const h = await getFeedHealth();
  const failing = h.checks.filter((c) => !c.ok);
  if (!failing.length) {
    return quiet ? <p className="mt-3 text-xs text-muted-foreground">Feeds fine at {h.at} PKT: {h.checks.map((c) => `${c.name} ${c.detail}`).join(" · ")}.</p> : null;
  }
  return (
    <Alert variant="error" className="mt-3 text-red-800">
      <AlertDescription className="text-inherit">
        <p className="font-medium">A live feed has a problem (checked {h.at} PKT)</p>
        <ul className="mt-1 list-disc pl-5">
          {failing.map((c) => (
            <li key={c.name}>{c.name}: {c.detail}</li>
          ))}
        </ul>
        <p className="mt-1 text-xs">Numbers that come from this feed may be old until it answers again.</p>
      </AlertDescription>
    </Alert>
  );
}
