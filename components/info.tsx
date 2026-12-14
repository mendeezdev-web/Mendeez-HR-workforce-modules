"use client";

import { InfoIcon } from "lucide-react";
import { Popover as PopoverPrimitive } from "@base-ui/react/popover";
import { cn } from "cn";

/**
 * The small "i" that holds a page's explanation, so the page shows numbers first and the wording only when asked for.
 * It looks like the tooltip, but opens on a tap as well as on hover, because a plain tooltip never opens on a phone.
 * A tap outside, or Escape, closes it. `label` adds a word next to the icon when it stands alone on a line.
 */
export function Info({ children, label, className }: { children: React.ReactNode; label?: string; className?: string }) {
  return (
    <PopoverPrimitive.Root>
      <PopoverPrimitive.Trigger
        openOnHover
        delay={80}
        closeDelay={120}
        aria-label={label ?? "More about this"}
        className={cn(
          // the ring of padding makes the touch target bigger than the icon without moving the text around it
          "relative -my-1 inline-flex items-center gap-1 rounded-md p-1 align-middle text-xs font-normal normal-case tracking-normal text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 data-popup-open:text-foreground after:absolute after:-inset-1.5",
          className,
        )}
      >
        <InfoIcon className="size-3.5 shrink-0" aria-hidden />
        {label ? <span className="underline decoration-dotted underline-offset-4">{label}</span> : null}
      </PopoverPrimitive.Trigger>
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Positioner side="top" align="center" sideOffset={6} collisionPadding={12} className="isolate z-50">
          <PopoverPrimitive.Popup
            data-slot="tooltip-content"
            className="z-50 max-h-[60svh] w-max max-w-[min(22rem,calc(100vw-1.5rem))] origin-(--transform-origin) overflow-y-auto rounded-md bg-foreground px-3 py-2 text-left text-xs leading-relaxed font-normal normal-case tracking-normal whitespace-normal text-background shadow-md outline-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95 [&_a]:underline"
          >
            {children}
          </PopoverPrimitive.Popup>
        </PopoverPrimitive.Positioner>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}
