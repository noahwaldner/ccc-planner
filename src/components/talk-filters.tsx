import type { PreferenceKey } from "@shared/types";
import { CalendarDays, ChevronDown, Search } from "lucide-react";
import { useEffect, useMemo, useRef, type ReactNode } from "react";
import { MultiSelect, Swatch } from "@/components/multi-select";
import { ShowUnselected } from "@/components/show-unselected";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useHalfnarp } from "@/hooks/use-halfnarp";
import { usePreferenceFlag } from "@/hooks/use-preference";
import { conferenceDays, formatDay, isScheduled, matchesFilter, type Talk } from "@/lib/talks";
import { useUrlState } from "@/lib/url-state";

export type View = "schedule" | "list";

const asString = (v: string) => v || null;
const asList = (v: string[]) => (v.length ? v.join(",") : null);
/** URL form of the view: nothing for the default (schedule), or "list". */
const asView = (v: View) => (v === "list" ? "list" : null);
const asDay = (d: string | null) => d;

/** Whether a talk is on the chosen day of the schedule (null = all days). */
export function onDay(talk: Talk, day: string | null) {
  return day === null || talk.day === day;
}

/**
 * Filter state shared by the Personal and Team pages (each page keeps its own copy).
 * Everything is mirrored in the URL (?q=&track=&lang=&unselected=&view=&day=), validated against the talk data.
 * The view defaults to the schedule (all days in one timetable), or the list while nothing is scheduled yet.
 * `day` narrows the schedule to one day; it's picked in the schedule's own top bar (<DayFilter>).
 */
export function useTalkFilters({
  showUnselected: defaultShowUnselected,
  preference,
}: {
  showUnselected: boolean;
  /** Remember "Show unselected" for the member under this key. */
  preference?: PreferenceKey;
}) {
  const { talks, tracks: allTracks } = useHalfnarp();
  const scheduled = isScheduled(talks);
  const days = useMemo(() => conferenceDays(talks), [talks]);
  const known = useMemo(
    // Events without a language (most self-organized sessions) have "", which is no language to filter by.
    () => ({ tracks: new Set(allTracks.map((t) => t.key)), langs: new Set(talks.map((t) => t.language).filter(Boolean)) }),
    [allTracks, talks],
  );

  const [query, setQuery] = useUrlState("q", (raw) => raw ?? "", asString);
  /** Tracks to show; empty = all. */
  const [tracks, setTracks] = useUrlState("track", (raw) => (raw ?? "").split(",").filter((k) => known.tracks.has(k)), asList);
  /** Languages to show; empty = all. */
  const [languages, setLanguages] = useUrlState("lang", (raw) => (raw ?? "").split(",").filter((k) => known.langs.has(k)), asList);
  const [showUnselected, setShowUnselected] = usePreferenceFlag("unselected", preference, defaultShowUnselected);
  /** Curated talks only (default), or also assembly events and self-organized sessions. */
  const [showAll, setShowAll] = usePreferenceFlag("all", "showAllEvents", false);
  const hasExtras = useMemo(() => talks.some((t) => t.kind !== "curated"), [talks]);
  /** The talks in scope for the curated/all switch; everything else filters within these. */
  const scope = useMemo(() => (showAll || !hasExtras ? talks : talks.filter((t) => t.kind === "curated")), [talks, showAll, hasExtras]);
  const [view, setView] = useUrlState<View>("view", (raw) => (raw === "list" || !scheduled ? "list" : "schedule"), asView);
  const [day, setDay] = useUrlState<string | null>("day", (raw) => (raw && days.includes(raw) ? raw : null), asDay);
  const searchRef = useRef<HTMLInputElement>(null);

  // Shortcuts from the original: L = list, 0/1-9 = day, / = search. Plus A = schedule with all days.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement;
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "l" || e.key === "L") setView("list");
      else if ((e.key === "a" || e.key === "A") && scheduled) {
        setView("schedule");
        setDay(null);
      }
      else if (e.key === "/") {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (/^[0-9]$/.test(e.key) && scheduled) {
        const day = days[e.key === "0" ? 0 : Number(e.key) - 1];
        if (day) {
          setView("schedule");
          setDay(day);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [days, scheduled]);

  return {
    query,
    setQuery,
    tracks,
    setTracks,
    languages,
    setLanguages,
    showUnselected,
    setShowUnselected,
    showAll,
    setShowAll,
    hasExtras,
    scope,
    view,
    setView,
    day,
    setDay,
    searchRef,
    scheduled,
    days,
  };
}

export type TalkFiltersState = ReturnType<typeof useTalkFilters>;

/**
 * Apply search + track filter, and hide unselected talks unless "Show unselected" is on.
 * "Selected" means picked by me (Personal) or by the filtered people (Team).
 */
export function useFilteredTalks(f: TalkFiltersState, isSelected: (talk: Talk) => boolean): Talk[] {
  const { trackByKey } = useHalfnarp();
  return useMemo(() => {
    // Picked tracks that the curated/all switch hides don't count, so switching never leaves an empty page.
    const inScope = new Set(f.scope.map((t) => t.trackKey));
    const tracks = f.tracks.filter((k) => inScope.has(k));
    return f.scope.filter(
      (t) =>
        (f.showUnselected || isSelected(t)) &&
        (tracks.length === 0 || tracks.includes(t.trackKey)) &&
        (f.languages.length === 0 || f.languages.includes(t.language)) &&
        matchesFilter(t, f.query, trackByKey.get(t.trackKey)?.name ?? ""),
    );
  }, [f.scope, trackByKey, f.showUnselected, f.tracks, f.languages, f.query, isSelected]);
}

const LANGUAGE_NAMES: Record<string, string> = { de: "Deutsch", en: "English" };

/** Languages present in the talk list, most common first, e.g. "English · EN". */
function languageOptions(talks: Talk[]) {
  const counts = new Map<string, number>();
  for (const t of talks) if (t.language) counts.set(t.language, (counts.get(t.language) ?? 0) + 1);
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([code, count]) => ({
      value: code,
      label: LANGUAGE_NAMES[code] ?? code.toUpperCase(),
      icon: <span className="w-5 font-mono text-[10px] text-muted-foreground uppercase">{code}</span>,
      hint: count,
    }));
}

/** The filter bar. `leading` holds page-specific controls (Team: people + Any/All). */
export function TalkFilters({ f, leading }: { f: TalkFiltersState; leading?: ReactNode }) {
  const { tracks: allTracks } = useHalfnarp();
  const talks = f.scope;
  const tracks = useMemo(() => {
    const present = new Set(talks.map((t) => t.trackKey));
    return allTracks.filter((t) => present.has(t.key));
  }, [allTracks, talks]);
  return (
    <div className="mb-6 flex flex-wrap items-center gap-2">
      {leading}
      {f.hasExtras && (
        <ToggleGroup type="single" variant="outline" value={f.showAll ? "all" : "curated"} onValueChange={(v) => v && f.setShowAll(v === "all")}>
          <ToggleGroupItem value="curated" title="Only the curated Fahrplan talks">
            Curated
          </ToggleGroupItem>
          <ToggleGroupItem value="all" title="Also assembly events and self-organized sessions">
            All events
          </ToggleGroupItem>
        </ToggleGroup>
      )}
      <div className="relative w-full sm:max-w-xs">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input ref={f.searchRef} placeholder="Search talks  ( / )" value={f.query} onChange={(e) => f.setQuery(e.target.value)} className="pl-8" />
      </div>
      <MultiSelect
        allLabel="All tracks"
        searchPlaceholder="Search tracks…"
        options={tracks.map((t) => ({
          value: t.key,
          label: t.name,
          icon: <Swatch color={t.color} />,
          hint: talks.filter((x) => x.trackKey === t.key).length,
        }))}
        value={f.tracks}
        onChange={f.setTracks}
      />
      <MultiSelect
        allLabel="All languages"
        searchPlaceholder="Search languages…"
        options={languageOptions(talks)}
        value={f.languages}
        onChange={f.setLanguages}
      />
      <ShowUnselected checked={f.showUnselected} onCheckedChange={f.setShowUnselected} />
      <div className="ml-auto flex items-center gap-2">
        {f.scheduled && (
          <ToggleGroup type="single" variant="outline" value={f.view} onValueChange={(v) => v && f.setView(v as View)}>
            <ToggleGroupItem value="schedule" title="Schedule (A, or 1–9 for a day)">
              Schedule
            </ToggleGroupItem>
            <ToggleGroupItem value="list" title="List (L)">
              List
            </ToggleGroupItem>
          </ToggleGroup>
        )}
      </div>
    </div>
  );
}

/** "All days" / "Day 1 · Sun 27 Dec" picker for the schedule's top bar. */
export function DayFilter({ f }: { f: TalkFiltersState }) {
  const label = f.day ? `Day ${f.days.indexOf(f.day) + 1} · ${formatDay(f.day)}` : "All days";
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" className="h-7 gap-1.5 text-xs">
          <CalendarDays className="size-3.5" />
          {label}
          <ChevronDown className="size-3.5 opacity-60" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuRadioGroup value={f.day ?? "all"} onValueChange={(v) => f.setDay(v === "all" ? null : v)}>
          <DropdownMenuRadioItem value="all">
            All days
            <DropdownMenuShortcut>A</DropdownMenuShortcut>
          </DropdownMenuRadioItem>
          {f.days.map((d, i) => (
            <DropdownMenuRadioItem key={d} value={d}>
              Day {i + 1} · {formatDay(d)}
              <DropdownMenuShortcut>{i + 1}</DropdownMenuShortcut>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
