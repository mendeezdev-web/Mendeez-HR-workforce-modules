"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { ChevronDownIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export function NavMenu({
  label,
  items,
}: {
  label: string;
  items: { href: string; label: string; current?: boolean; detail?: string }[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [target, setTarget] = useState<string | null>(null);
  const current = items.find((item) => item.current);
  const opening = pending ? items.find((item) => item.href === target) : undefined;

  function open(href: string) {
    setTarget(href);
    startTransition(() => {
      router.push(href);
    });
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="outline" className="min-w-48 justify-between" disabled={pending} />}>
        <span className="truncate">{opening ? `Opening ${opening.label}…` : current ? current.label : label}</span>
        {pending ? (
          <span className="size-4 shrink-0 animate-spin rounded-full border-2 border-current border-t-transparent" role="status" aria-label="Loading" />
        ) : (
          <ChevronDownIcon />
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent className="max-h-80 min-w-56">
        {items.map((item) => (
          <DropdownMenuItem
            key={item.href}
            onClick={() => open(item.href)}
            className={item.current ? "bg-primary text-primary-foreground focus:bg-primary focus:text-primary-foreground focus:**:text-primary-foreground" : undefined}
          >
            <span className="flex min-w-0 flex-col">
              <span>{item.label}</span>
              {item.detail ? <span className="text-xs text-muted-foreground">{item.detail}</span> : null}
            </span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
