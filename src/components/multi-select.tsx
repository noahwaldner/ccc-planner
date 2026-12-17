import { CheckIcon, ChevronsUpDown } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

export interface MultiSelectOption {
  value: string;
  label: string;
  /** Rendered before the label, e.g. a color swatch or avatar. */
  icon?: ReactNode;
  /** Extra right-aligned text, e.g. a count. */
  hint?: ReactNode;
}

interface MultiSelectProps {
  options: MultiSelectOption[];
  /** Selected values. Empty means "nothing filtered" and shows `allLabel`. */
  value: string[];
  onChange: (value: string[]) => void;
  allLabel: string;
  searchPlaceholder?: string;
  maxBadges?: number;
  className?: string;
}

/** shadcn-style multi-select: Popover + Command with checkable items, selection shown as badges. */
export function MultiSelect({
  options,
  value,
  onChange,
  allLabel,
  searchPlaceholder = "Search…",
  maxBadges = 2,
  className,
}: MultiSelectProps) {
  const [open, setOpen] = useState(false);
  const selected = new Set(value);
  const chosen = options.filter((o) => selected.has(o.value));

  const toggle = (v: string) => {
    const next = new Set(selected);
    if (next.has(v)) next.delete(v);
    else next.add(v);
    onChange(options.map((o) => o.value).filter((x) => next.has(x)));
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        {/* Never wider than the filter bar (phones): long names truncate instead of overflowing the screen. */}
        <Button
          variant="outline"
          role="combobox"
          aria-expanded={open}
          className={cn("h-9 max-w-full min-w-0 shrink justify-between gap-2 px-3", className)}
        >
          <span className="flex min-w-0 items-center gap-1 overflow-hidden">
            {chosen.length === 0 ? (
              <span className="font-normal">{allLabel}</span>
            ) : (
              <>
                {chosen.slice(0, maxBadges).map((o) => (
                  <Badge
                    key={o.value}
                    variant="secondary"
                    // Fixed height so the trigger stays as tall as the other controls; shrink icons (avatars) to fit.
                    className="h-6 max-w-40 min-w-0 shrink gap-1.5 px-1.5 py-0 [&>:first-child]:size-4 [&>:first-child]:text-[8px]"
                    title={o.label}
                  >
                    {o.icon}
                    <span className="truncate">{o.label}</span>
                  </Badge>
                ))}
                {chosen.length > maxBadges && (
                  <Badge variant="secondary" className="h-6 shrink-0 px-1.5 py-0">
                    +{chosen.length - maxBadges}
                  </Badge>
                )}
              </>
            )}
          </span>
          <ChevronsUpDown className="shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-72 p-0" align="start">
        {/* Items are keyed by their unique value; search matches the label only (see `keywords`). */}
        <Command
          filter={(_value, search, keywords) =>
            (keywords ?? []).join(" ").toLowerCase().includes(search.trim().toLowerCase()) ? 1 : 0
          }
        >
          <CommandInput placeholder={searchPlaceholder} />
          <CommandList>
            <CommandEmpty>Nothing found.</CommandEmpty>
            <CommandGroup>
              {options.map((o) => {
                const isSelected = selected.has(o.value);
                return (
                  <CommandItem key={o.value} value={o.value} keywords={[o.label]} onSelect={() => toggle(o.value)}>
                    <span
                      className={cn(
                        "flex size-4 items-center justify-center border border-primary",
                        isSelected ? "bg-primary text-primary-foreground" : "opacity-50 [&_svg]:invisible",
                      )}
                    >
                      <CheckIcon className="size-3 text-primary-foreground" />
                    </span>
                    {o.icon}
                    <span className="flex-1 truncate">{o.label}</span>
                    {o.hint && <span className="text-xs text-muted-foreground">{o.hint}</span>}
                  </CommandItem>
                );
              })}
            </CommandGroup>
            {value.length > 0 && (
              <>
                <CommandSeparator />
                <CommandGroup>
                  <CommandItem value="__clear__" keywords={[]} onSelect={() => onChange([])} className="justify-center text-center">
                    Clear filter
                  </CommandItem>
                </CommandGroup>
              </>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

/** Small square color swatch, used as a track legend. */
export function Swatch({ color, className }: { color: string; className?: string }) {
  return <span className={cn("inline-block size-2.5 shrink-0", className)} style={{ background: color }} aria-hidden />;
}
