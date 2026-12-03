import { Separator } from "@/components/ui/separator";
import { SidebarTrigger } from "@/components/ui/sidebar";

// Page header and content only. The sidebar is rendered once in app/layout.tsx so it
// does not unmount between pages. `email` is still accepted so existing pages don't change.
export function Shell({
  title,
  children,
}: {
  title: string;
  email?: string;
  children: React.ReactNode;
}) {
  return (
    <>
      <header className="flex h-14 shrink-0 items-center gap-2 border-b px-4">
        <SidebarTrigger />
        <Separator orientation="vertical" className="h-4" />
        <h1 className="font-heading text-base font-semibold tracking-tight">{title}</h1>
      </header>
      <div className="w-full flex-1 p-6">{children}</div>
    </>
  );
}
