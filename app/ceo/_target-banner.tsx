import type { TargetBannerTargetsDoc } from "@/lib/types";
import Link from "next/link";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { pakistanNow } from "@/lib/cron/promote-month";
import { readAppConfig } from "@/lib/live/app-config";
import { getLiveProjection } from "@/lib/live/projection-live";
import { fifteenthPush } from "@/lib/projection/push";

function nextMonthOf(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 7);
}

// What the 15th push used to send, shown on the CEO page instead: from the 15th until next month is approved. Computing
// the projection here also takes the 15th freeze when nobody has opened the targets page yet. Renders nothing otherwise,
// and nothing when the projection cannot be computed (the targets page says why).
export async function TargetBanner() {
  const now = pakistanNow(new Date());
  if (Number(now.stamp.slice(8, 10)) < 15) return null;
  const next = nextMonthOf(now.month);
  const targets = await readAppConfig<TargetBannerTargetsDoc>("targets");
  if (targets?.months?.[next]?.approved) return null;

  let msg: { title: string; body: string } | null = null;
  try {
    const p = await getLiveProjection();
    if (p.value.proposal?.month === next) msg = fifteenthPush(p.value as unknown as Parameters<typeof fifteenthPush>[0]);
  } catch {
    msg = null;
  }
  if (!msg) return null;
  return (
    <Alert variant="warning" className="mt-4 rounded-xl p-4">
      <AlertDescription className="text-inherit">
        <p className="font-medium">{msg.title}</p>
        <p className="mt-1 whitespace-pre-line">{msg.body}</p>
        <Link href="/ceo/targets" className="mt-2 inline-block underline">Open sales targets</Link>
      </AlertDescription>
    </Alert>
  );
}
