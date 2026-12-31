import { LoadingStatus } from "@/components/loading/loading-status";
import { PageSkeleton, type SkeletonKind } from "@/components/loading/skeletons";
import { Separator } from "@/components/ui/separator";
import { SidebarTrigger } from "@/components/ui/sidebar";

/**
 * The loading screen shown in the content area while a page's live numbers are read. The sidebar stays visible
 * around it. Each page folder has a one-line loading.tsx that renders this with the page's title, so the header is
 * already right when the page opens and only the figures are still coming. `kind` picks the placeholder shapes:
 * "dashboard" (figures, a chart, a table), "table", "form", "detail" or "cards".
 */
export function PageLoading({ title, kind = "dashboard" }: { title?: string; kind?: SkeletonKind }) {
  return (
    <>
      <header className="flex h-14 shrink-0 items-center gap-2 border-b px-4 group-data-bell/inset:pr-14">
        <SidebarTrigger />
        <Separator orientation="vertical" className="h-4" />
        {title ? (
          <h1 className="font-heading text-base font-semibold tracking-tight">{title}</h1>
        ) : (
          <div className="skeleton h-4 w-28 rounded" />
        )}
      </header>
      <div className="page-enter flex w-full flex-1 flex-col gap-4 p-6">
        <LoadingStatus text="Loading live numbers…" />
        <PageSkeleton kind={kind} />
      </div>
    </>
  );
}
