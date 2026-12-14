"use client";

import { useEffect, useState } from "react";
import { ChevronDownIcon, LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export function SubmitMenu({
  form,
  label,
  name,
  items,
}: {
  form: string;
  label: string;
  name: string;
  items: { value: string; label: string; destructive?: boolean }[];
}) {
  // The choice is sent by a form elsewhere on the page, so the trigger shows the loading itself. The page comes back
  // with a fresh `items` list once the save is done, which ends it; the timer is the fallback if it does not.
  const [sent, setSent] = useState<unknown>(null);
  const busy = sent === items;
  useEffect(() => {
    if (!busy) return;
    const timer = setTimeout(() => setSent(null), 10_000);
    return () => clearTimeout(timer);
  }, [busy]);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button type="button" variant="outline" size="sm" disabled={busy} />}>
        {label}
        {busy ? <LoaderCircle className="animate-spin" /> : <ChevronDownIcon />}
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        {items.map((item) => (
          <DropdownMenuItem
            key={item.label}
            variant={item.destructive ? "destructive" : "default"}
            nativeButton
            onClick={() => setSent(items)}
            render={<button type="submit" form={form} name={name} value={item.value} />}
          >
            {item.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
