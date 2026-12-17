import { ChevronDown, Star, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { formatDuration, type TalkConflict } from "@/lib/bands";
import { formatDay, type Talk } from "@/lib/talks";
import { cn } from "@/lib/utils";

/** "HH:MM" for a minute of the conference day (can exceed 1440 for after-midnight talks). */
function hhmm(minute: number): string {
  return `${String(Math.floor(minute / 60) % 24).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
}

/** Remembered across reloads, so a collapsed list stays out of the way while browsing the schedule. */
const COLLAPSED_KEY = "ccc-planner:conflicts-collapsed";

function readCollapsed(): boolean {
  try {
    return localStorage.getItem(COLLAPSED_KEY) === "1";
  } catch {
    return false;
  }
}

interface ConflictListProps {
  /** Overlaps among my picks (see `dayConflicts`), earliest day first. */
  conflicts: TalkConflict[];
  favourites: Set<string>;
  /** Drop the picks that aren't starred in the given conflicts (favourites stay). */
  onKeepFavourites: (conflicts: TalkConflict[]) => void;
  onOpenTalk: (key: string) => void;
}

/**
 * Where my picks run at the same time, with the starred ones marked: the "which one do I actually go
 * to?" list. One tap drops the unstarred talks of a clash and keeps the favourite.
 */
export function ConflictList({ conflicts, favourites, onKeepFavourites, onOpenTalk }: ConflictListProps) {
  const [collapsed, setCollapsed] = useState(readCollapsed);
  if (conflicts.length === 0) return null;

  const toggle = () => {
    const next = !collapsed;
    setCollapsed(next);
    try {
      localStorage.setItem(COLLAPSED_KEY, next ? "1" : "0");
    } catch {
      // Private mode etc.: the toggle still works for this visit.
    }
  };

  /** Clashes with at least one favourite: the ones a single tap can settle. */
  const resolvable = conflicts.filter((c) => c.talks.some((t) => favourites.has(t.key)));
  const bare = conflicts.length - resolvable.length;

  return (
    <section className="mb-6 rounded-lg border bg-card/40" aria-label="Conflicts between your picks">
      <div className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2", !collapsed && "border-b")}>
        <button
          type="button"
          onClick={toggle}
          aria-expanded={!collapsed}
          aria-controls="conflict-list-items"
          title={collapsed ? "Show conflicts" : "Hide conflicts"}
          className="-mx-1 flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1 rounded-md px-1 text-left hover:bg-muted/60"
        >
          <ChevronDown
            className={cn("size-4 shrink-0 text-muted-foreground transition-transform", collapsed && "-rotate-90")}
          />
          <TriangleAlert className="size-4 shrink-0 text-red-500" />
          <span className="text-sm font-semibold">
            {conflicts.length} {conflicts.length === 1 ? "conflict" : "conflicts"}
          </span>
          <span className="text-xs text-muted-foreground">
            {bare === 0
              ? "Every clash has a favourite to keep."
              : `${bare} without a favourite — star the one you'd keep.`}
          </span>
        </button>
        {resolvable.length > 1 && (
          <Button
            size="sm"
            variant="outline"
            className="h-7 text-xs"
            onClick={() => onKeepFavourites(resolvable)}
            title="Drop every unstarred pick that clashes with a favourite"
          >
            <Star /> Resolve all {resolvable.length}
          </Button>
        )}
      </div>
      <ul id="conflict-list-items" className="divide-y" hidden={collapsed}>
        {conflicts.map((c) => {
          const starred = c.talks.filter((t) => favourites.has(t.key));
          const keepable = starred.length > 0;
          return (
            <li key={`${c.day}-${c.from}`} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2">
              <span className="font-mono text-xs whitespace-nowrap text-muted-foreground">
                {formatDay(c.day)} {hhmm(c.from)}–{hhmm(c.to)}
                <span className="ml-1.5 text-[11px]">({formatDuration(c.to - c.from)})</span>
              </span>
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                {c.talks.map((t) => (
                  <ConflictTalk key={t.key} talk={t} starred={favourites.has(t.key)} faded={keepable} onOpen={onOpenTalk} />
                ))}
              </div>
              <Button
                size="sm"
                variant="outline"
                className="h-7 text-xs"
                disabled={!keepable}
                onClick={() => onKeepFavourites([c])}
                title={
                  keepable
                    ? "Unpick the talks that aren't starred, keeping the favourite"
                    : "Every talk here is starred — unstar one, or drop one yourself"
                }
              >
                {keepable ? `Keep ${starred.length === 1 ? "favourite" : `${starred.length} favourites`}` : "No favourite"}
              </Button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** One pick inside a conflict: starred ones stand out, the rest fade once there is a favourite to keep. */
function ConflictTalk({
  talk,
  starred,
  faded,
  onOpen,
}: {
  talk: Talk;
  starred: boolean;
  faded: boolean;
  onOpen: (key: string) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onOpen(talk.key)}
      title={talk.title}
      className={cn(
        "flex max-w-full min-w-0 items-center gap-1.5 rounded-md border px-2 py-1 text-left text-xs transition-colors hover:bg-muted",
        starred ? "border-amber-400/70 bg-amber-400/5" : faded && "opacity-55",
      )}
    >
      <Star className={cn("size-3 shrink-0", starred ? "fill-amber-400 text-amber-400" : "text-muted-foreground/50")} />
      <span className="min-w-16 max-w-56 flex-1 truncate font-medium">{talk.title}</span>
      {talk.minuteOfDay !== null && (
        <span className="shrink-0 font-mono text-[11px] text-muted-foreground">{hhmm(talk.minuteOfDay)}</span>
      )}
    </button>
  );
}
