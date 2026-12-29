// The ads figures with cost and margin: every channel on one date range, and the cockpit. The same two views are in the
// e-com report, where profit shows only to people who have this screen. The ad agency has this page and not the report.
import { Suspense } from "react";
import { CockpitView } from "@/app/ecom-report/_views/cockpit";
import { OverviewView, type OverviewQuery } from "@/app/ecom-report/_views/overview";
import { BlockLoading } from "@/components/block-loading";
import { LinkTabs } from "@/components/link-tabs";
import { Shell } from "@/components/shell";
import { requireModule } from "@/lib/access";
import { PERFORMANCE_VIEWS } from "@/lib/constants";

export const dynamic = "force-dynamic";

export default async function PerformancePage({ searchParams }: { searchParams: Promise<OverviewQuery & { view?: string }> }) {
  const email = await requireModule("performance");
  const q = await searchParams;
  const view = q.view === "cockpit" ? "cockpit" : "overview";
  return (
    <Shell title="Ads performance" email={email}>
      <LinkTabs label="Ads performance views" items={PERFORMANCE_VIEWS.map((v) => ({ href: `/performance?view=${v.id}`, label: v.label, current: v.id === view }))} />
      <Suspense key={view} fallback={<BlockLoading label={view} kind="dashboard" />}>
        {view === "cockpit" ? <CockpitView profit /> : <OverviewView q={q} base="/performance?view=overview" profit />}
      </Suspense>
    </Shell>
  );
}
