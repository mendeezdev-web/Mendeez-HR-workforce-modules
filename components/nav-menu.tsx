"use client";

import Link from "next/link";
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
  const current = items.find((item) => item.current);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="outline" className="min-w-48 justify-between" />}>
        <span className="truncate">{current ? current.label : label}</span>
        <ChevronDownIcon />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="max-h-80 min-w-56">
        {items.map((item) => (
          <DropdownMenuItem
            key={item.href}
            render={<Link href={item.href} />}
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
