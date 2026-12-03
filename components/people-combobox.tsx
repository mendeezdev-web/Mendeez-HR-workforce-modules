"use client";

import * as React from "react";
import { CheckIcon, ChevronsUpDownIcon } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

export type ComboboxOption = {
  value: string;
  label: string;
  /** Options with the same group are listed under one heading. */
  group?: string;
};

/**
 * A searchable dropdown (shadcn Command inside a Popover). The chosen value is sent with the surrounding form
 * as a hidden input named `name`, so it works with a plain GET form.
 */
export function PeopleCombobox({
  name,
  options,
  defaultValue = "",
  ariaLabel,
  placeholder = "Pick one",
  searchPlaceholder = "Search…",
  emptyText = "No match.",
}: {
  name: string;
  options: ComboboxOption[];
  defaultValue?: string;
  ariaLabel: string;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
}) {
  const [open, setOpen] = React.useState(false);
  const [value, setValue] = React.useState(defaultValue);
  const selected = options.find((option) => option.value === value);

  const groups = React.useMemo(() => {
    const map = new Map<string, ComboboxOption[]>();
    for (const option of options) {
      const key = option.group || "";
      map.set(key, [...(map.get(key) || []), option]);
    }
    return [...map.entries()];
  }, [options]);

  return (
    <>
      <input type="hidden" name={name} value={value} />
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          render={
            <Button
              variant="outline"
              role="combobox"
              aria-expanded={open}
              aria-label={ariaLabel}
              className="h-9 min-w-72 justify-between bg-card px-3 font-normal"
            />
          }
        >
          <span className={cn("truncate", !selected && "text-muted-foreground")}>
            {selected ? selected.label : placeholder}
          </span>
          <ChevronsUpDownIcon className="ml-2 opacity-50" />
        </PopoverTrigger>
        <PopoverContent className="w-80 p-0" align="start">
          <Command>
            <CommandInput placeholder={searchPlaceholder} />
            <CommandList>
              <CommandEmpty>{emptyText}</CommandEmpty>
              {groups.map(([group, items]) => (
                <CommandGroup key={group || "all"} heading={group || undefined}>
                  {items.map((option) => (
                    <CommandItem
                      key={option.value}
                      value={`${option.label} ${option.value}`}
                      onSelect={() => {
                        setValue(option.value);
                        setOpen(false);
                      }}
                    >
                      <CheckIcon className={cn("mr-2 size-4", value === option.value ? "opacity-100" : "opacity-0")} />
                      {option.label}
                    </CommandItem>
                  ))}
                </CommandGroup>
              ))}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </>
  );
}
