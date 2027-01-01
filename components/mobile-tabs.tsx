"use client";

import { cn } from "cn";
import { Bell, CalendarDays, House, ListChecks, Menu } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSidebar } from "@/components/ui/sidebar";

const TABS = [
  { href: "/my", label: "Home", icon: House },
  { href: "/tasks", label: "Tasks", icon: ListChecks },
  { href: "/meetings", label: "Meetings", icon: CalendarDays },
  { href: "/notifications", label: "Alerts", icon: Bell },
] as const;

const tab = "flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px] text-muted-foreground";

/**
 * The bar across the bottom of a phone: the four pages everyone uses, and the full menu. Not drawn on a wider screen,
 * where the sidebar is always there. `tasks` is false for a login without the Tasks page.
 */
export function MobileTabs({ tasks }: { tasks: boolean }) {
  const path = usePathname();
  const { toggleSidebar } = useSidebar();
  const tabs = TABS.filter((t) => tasks || t.href !== "/tasks");
  return (
    <nav aria-label="App" className="fixed inset-x-0 bottom-0 z-30 border-t bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden print:hidden">
      <ul className="grid" style={{ gridTemplateColumns: `repeat(${tabs.length + 1}, minmax(0, 1fr))` }}>
        {tabs.map(({ href, label, icon: Icon }) => {
          const here = path === href || path.startsWith(`${href}/`);
          return (
            <li key={href}>
              <Link href={href} aria-current={here ? "page" : undefined} className={cn(tab, here && "font-medium text-foreground")}>
                <Icon className="size-5" aria-hidden />
                {label}
              </Link>
            </li>
          );
        })}
        <li>
          <button type="button" onClick={toggleSidebar} className={cn(tab, "w-full")}>
            <Menu className="size-5" aria-hidden />
            Menu
          </button>
        </li>
      </ul>
    </nav>
  );
}
