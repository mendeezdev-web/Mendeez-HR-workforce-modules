import { Separator } from "@/components/ui/separator";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { Info } from "@/components/info";
import { RefreshButton } from "@/components/refresh-button";
import { pageFeedState } from "@/lib/services/cache";

/** "14:32" in Pakistan time. */
function pktClock(ms: number) {
  return new Date(ms + 5 * 3600 * 1000).toISOString().slice(11, 16);
}

// Page header and content only. The sidebar is rendered once in app/layout.tsx so it
// does not unmount between pages. `email` is still accepted so existing pages don't change.
// When the page read live feeds before rendering, the header shows how old the oldest one is and a refresh button.
export function Shell({
  title,
  info,
  children,
}: {
  title: string;
  /** What the page is for. It sits under the "i" next to the title instead of taking a paragraph on the page. */
  info?: React.ReactNode;
  email?: string;
  children: React.ReactNode;
}) {
  const feeds = pageFeedState();
  return (
    <>
      <header className="flex h-14 shrink-0 items-center gap-2 border-b px-4 group-data-bell/inset:pr-14">
        <SidebarTrigger />
        <Separator orientation="vertical" className="h-4" />
        <h1 className="min-w-0 truncate font-heading text-base font-semibold tracking-tight">{title}</h1>
        {info ? <Info>{info}</Info> : null}
        {feeds.keys.length > 0 && <RefreshButton keys={feeds.keys} builtAt={feeds.oldest == null ? null : pktClock(feeds.oldest)} />}
      </header>
      {/* page-enter: the parts of a new page slide in one after another; data-page-content: dimmed while the next
          page is on its way (both in globals.css) */}
      <div data-page-content="" className="page-enter w-full flex-1 p-6">{children}</div>
    </>
  );
}
