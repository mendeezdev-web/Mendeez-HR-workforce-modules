"use client";

// Several people picked from a searchable list (shadcn Command inside a Popover, like components/people-combobox.tsx).
// Each chosen person is sent with the surrounding form as a hidden input named `name`.
import * as React from "react";
import { CheckIcon, ChevronsUpDownIcon, XIcon } from "lucide-react";
import { cn } from "cn";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

export type PickOption = { value: string; label: string; hint?: string };

export function PeoplePicker({
  name,
  options,
  defaultValue = [],
  ariaLabel,
  placeholder = "Nobody yet",
  max = 200,
}: {
  name: string;
  options: PickOption[];
  defaultValue?: string[];
  ariaLabel: string;
  placeholder?: string;
  max?: number;
}) {
  const [open, setOpen] = React.useState(false);
  const [picked, setPicked] = React.useState<string[]>(defaultValue);
  const labelOf = (value: string) => options.find((o) => o.value === value)?.label || value;
  const toggle = (value: string) => setPicked((now) => (now.includes(value) ? now.filter((v) => v !== value) : now.length < max ? [...now, value] : now));

  return (
    <div className="grid gap-2">
      {picked.map((value) => (
        <input key={value} type="hidden" name={name} value={value} />
      ))}
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          render={<Button variant="outline" role="combobox" aria-expanded={open} aria-label={ariaLabel} className="h-9 w-full justify-between bg-card px-3 font-normal" />}
        >
          <span className={cn("truncate", !picked.length && "text-muted-foreground")}>
            {picked.length ? `${picked.length} ${picked.length === 1 ? "person" : "people"} picked` : placeholder}
          </span>
          <ChevronsUpDownIcon className="ml-2 opacity-50" />
        </PopoverTrigger>
        <PopoverContent className="w-80 p-0" align="start">
          <Command>
            <CommandInput placeholder="Search by name…" />
            <CommandList>
              <CommandEmpty>No match.</CommandEmpty>
              <CommandGroup>
                {options.map((option) => (
                  <CommandItem key={option.value} value={`${option.label} ${option.hint || ""} ${option.value}`} onSelect={() => toggle(option.value)}>
                    <CheckIcon className={cn("mr-2 size-4", picked.includes(option.value) ? "opacity-100" : "opacity-0")} />
                    <span className="min-w-0 flex-1 truncate">{option.label}</span>
                    {option.hint ? <span className="ml-2 shrink-0 text-xs text-muted-foreground">{option.hint}</span> : null}
                  </CommandItem>
                ))}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      {picked.length ? (
        <ul className="flex flex-wrap gap-1.5" aria-label={`${ariaLabel}: picked`}>
          {picked.map((value) => (
            <li key={value}>
              <Badge variant="secondary" className="h-6 gap-1 pr-1">
                {labelOf(value)}
                <button type="button" onClick={() => toggle(value)} aria-label={`Remove ${labelOf(value)}`} className="rounded-full p-0.5 outline-none hover:bg-foreground/10 focus-visible:ring-2 focus-visible:ring-ring/50">
                  <XIcon className="size-3" />
                </button>
              </Badge>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
