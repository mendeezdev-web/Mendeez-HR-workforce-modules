"use client";

// A row of page tabs: shadcn Tabs (components/ui/tabs.tsx) whose tabs are links. Each tab has its own address, so the
// server builds only the open tab, Back works and a tab can be shared as a link. The tab being opened shows a spinner
// until its page arrives.

import Link, { useLinkStatus } from "next/link";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "cn";

export type LinkTab = { href: string; label: string; current?: boolean };

function Opening() {
  const { pending } = useLinkStatus();
  return (
    <span
      aria-hidden
      className={cn(
        "pointer-events-none absolute top-0.5 right-0.5 size-2 animate-spin rounded-full border border-current border-t-transparent transition-opacity",
        pending ? "opacity-100" : "opacity-0",
      )}
    />
  );
}

export function LinkTabs({ label, items, className }: { label: string; items: LinkTab[]; className?: string }) {
  const current = items.find((t) => t.current)?.href ?? null;
  return (
    <Tabs value={current} className={cn("mt-4", className)}>
      <TabsList aria-label={label} className="h-auto max-w-full flex-wrap justify-start">
        {items.map((t) => (
          <TabsTrigger
            key={t.href}
            value={t.href}
            nativeButton={false}
            render={<Link href={t.href} aria-current={t.current ? "page" : undefined} />}
            className="h-7 flex-none px-2.5"
          >
            {t.label}
            <Opening />
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}
