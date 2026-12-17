import type { TeamPerson } from "@shared/types";
import { Loader2, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { PersonAvatar, PersonStack } from "@/components/member-avatars";
import { ScheduleBlock, ScheduleGrid } from "@/components/schedule-grid";
import { CardGrid, TalkCard, TalkDetailsDialog, TalkWhen } from "@/components/talk-card";
import { DayFilter, onDay, TalkFilters, useFilteredTalks, useTalkFilters } from "@/components/talk-filters";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useHalfnarp } from "@/hooks/use-halfnarp";
import { usePreferenceFlag } from "@/hooks/use-preference";
import { api } from "@/lib/api";
import { formatTime, type Talk } from "@/lib/talks";
import { filterTeamTalks, type Match } from "@/lib/team";
import { cn } from "@/lib/utils";
import { useOpenTalk, useUrlState } from "@/lib/url-state";

const asList = (v: string[]) => (v.length ? v.join(",") : null);
const asMatch = (v: Match) => (v === "and" ? "and" : null);

export function TeamView() {
  const { config, talks, talkByKey, trackByKey, selection, toggle, me } = useHalfnarp();
  const [team, setTeam] = useState<TeamPerson[] | null>(null);
  const [loading, setLoading] = useState(false);
  /** Same filters as Personal, plus who and how to combine them. */
  const f = useTalkFilters({ showUnselected: false, preference: "showUnselected" });
  const [selectedIds, setSelectedIds] = useUrlState("people", (raw) => (raw ?? "").split(",").filter(Boolean), asList);
  const [match, setMatch] = useUrlState<Match>("match", (raw) => (raw === "and" ? "and" : "or"), asMatch);
  const [openKey, setOpenKey] = useOpenTalk();
  const [showFreeTime, setShowFreeTime] = usePreferenceFlag("free", "teamShowFreeTime", true);
  const [showOverlaps, setShowOverlaps] = usePreferenceFlag("overlaps", "teamShowOverlaps", false);
  const detail = openKey ? talkByKey.get(openKey) : undefined;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setTeam(await api.team());
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const onVisible = () => document.visibilityState === "visible" && void load();
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [load]);

  // My own entry follows local picks instantly (they sync in the background).
  const people = useMemo(() => {
    if (!team) return [];
    // Hidden from the team (Sharing dialog): leave myself out entirely, even before the server catches up.
    const hidden = me !== null && !me.share_with_team;
    const list = team.filter((p) => !(p.is_me && hidden)).map((p) => (p.is_me ? { ...p, talk_ids: [...selection] } : p));
    if (me && !hidden && !list.some((p) => p.is_me)) list.push({ id: me.id, name: me.name, talk_ids: [...selection], is_me: true });
    // Only people who share with the team and have picked at least one talk.
    return list.filter((p) => p.talk_ids.length > 0).sort((a, b) => a.name.localeCompare(b.name));
  }, [team, selection, me]);

  // Drop people from the URL that aren't (or no longer are) on the team.
  useEffect(() => {
    if (!team) return;
    setSelectedIds((ids) => {
      const valid = ids.filter((id) => people.some((p) => p.id === id));
      return valid.length === ids.length ? ids : valid;
    });
  }, [team, people, setSelectedIds]);

  // Who goes to each talk (always everyone, even when filtering by people), and which talks match people + Any/All.
  const { whoByKey, matched } = useMemo(() => {
    const all = filterTeamTalks(talks, people, [], match, true);
    const hits = new Set(filterTeamTalks(talks, people, selectedIds, match).map((r) => r.talk.key));
    return { whoByKey: new Map(all.map((r) => [r.talk.key, r.who])), matched: hits };
  }, [talks, people, selectedIds, match]);

  // On this page "selected" = picked by the filtered people.
  const isSelected = useCallback((t: Talk) => matched.has(t.key), [matched]);
  const visible = useFilteredTalks(f, isSelected);
  const sorted = useMemo(
    () =>
      [...visible].sort(
        (a, b) =>
          Number(matched.has(b.key)) - Number(matched.has(a.key)) ||
          (whoByKey.get(b.key)?.length ?? 0) - (whoByKey.get(a.key)?.length ?? 0) ||
          a.title.localeCompare(b.title),
      ),
    [visible, matched, whoByKey],
  );
  const matchedCount = visible.filter((t) => matched.has(t.key)).length;
  const roomNames = useMemo(() => new Map(talks.filter((t) => t.roomKey).map((t) => [t.roomKey!, t.roomName ?? t.roomKey!])), [talks]);

  if (!team)
    return (
      <div className="flex flex-1 items-center justify-center py-24">
        <Loader2 className="animate-spin text-muted-foreground" />
      </div>
    );

  return (
    <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6">
      <section className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight">Team</h1>
          <p className="text-muted-foreground">
            {people.length} {people.length === 1 ? "person has" : "people have"} picked talks.
          </p>
        </div>
        <Button variant="ghost" size="sm" onClick={() => void load()} disabled={loading}>
          <RefreshCw className={loading ? "animate-spin" : ""} /> Refresh
        </Button>
      </section>

      <PeopleBar
        people={people}
        selectedIds={selectedIds}
        onChange={setSelectedIds}
        match={match}
        onMatchChange={setMatch}
      />

      <TalkFilters f={f} />

      <p className="mb-4 text-sm text-muted-foreground">
        {matchedCount} {matchedCount === 1 ? "talk" : "talks"}
        {selectedIds.length >= 2 && (match === "and" ? " everyone selected goes to" : " any of the selected people go to")}
        {f.showUnselected && visible.length > matchedCount && `, plus ${visible.length - matchedCount} others`}
      </p>

      {f.view === "list" ? (
        sorted.length === 0 ? (
          <p className="py-16 text-center text-muted-foreground">
            {people.length === 0 ? "Nobody has picked talks yet." : "No talks match your filters."}
          </p>
        ) : (
          <CardGrid>
            {sorted.map((talk) => (
              <TalkCard
                key={talk.key}
                talk={talk}
                track={trackByKey.get(talk.trackKey)}
                people={whoByKey.get(talk.key) ?? []}
                meta={<TalkWhen talk={talk} />}
                className={cn(!matched.has(talk.key) && "opacity-50")}
                onShowDetails={() => setOpenKey(talk.key)}
              />
            ))}
          </CardGrid>
        )
      ) : (
        <ScheduleGrid
          talks={visible.filter((t) => onDay(t, f.day))}
          roomNames={roomNames}
          isFocus={isSelected}
          toolbarEnd={<DayFilter f={f} />}
          highlights={[
            { kind: "free", on: showFreeTime, onChange: setShowFreeTime },
            { kind: "overlap", on: showOverlaps, onChange: setShowOverlaps },
          ]}
          renderTalk={(t, h) => {
            const who = whoByKey.get(t.key) ?? [];
            return (
              <ScheduleBlock
                height={h}
                track={trackByKey.get(t.trackKey)}
                time={`${formatTime(t.start!, config.timezone)}–${formatTime(t.end!, config.timezone)}`}
                title={t.title}
                badges={who.length > 0 ? <PersonStack people={who} max={4} /> : undefined}
                selected={selection.has(t.key)}
                dimmed={!matched.has(t.key)}
                onClick={() => setOpenKey(t.key)}
              />
            );
          }}
        />
      )}

      {detail && (
        <TalkDetailsDialog
          talk={detail}
          track={trackByKey.get(detail.trackKey)}
          // Pick it for yourself right from here; your avatar joins "going" instantly.
          selected={selection.has(detail.key)}
          onToggle={me ? () => toggle(detail.key) : undefined}
          people={whoByKey.get(detail.key) ?? []}
          meta={<TalkWhen talk={detail} />}
          open
          onOpenChange={(o) => !o && setOpenKey(null)}
        />
      )}
    </main>
  );
}

/** Everyone on the team as toggle chips with their pick count. None selected = everyone. */
function PeopleBar({
  people,
  selectedIds,
  onChange,
  match,
  onMatchChange,
}: {
  people: TeamPerson[];
  selectedIds: string[];
  onChange: (ids: string[]) => void;
  match: Match;
  onMatchChange: (m: Match) => void;
}) {
  const toggle = (id: string) =>
    onChange(selectedIds.includes(id) ? selectedIds.filter((x) => x !== id) : [...selectedIds, id]);
  const chip = "h-auto gap-2 py-1 pl-1 pr-2";
  const on = "border-primary bg-primary/10 hover:bg-primary/15 dark:border-primary dark:bg-primary/15 dark:hover:bg-primary/25";

  return (
    <section className="mb-4 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-medium text-muted-foreground">
          {selectedIds.length ? `${selectedIds.length} of ${people.length} people selected` : "People"}
        </h2>
        <ToggleGroup
          type="single"
          variant="outline"
          size="sm"
          value={match}
          onValueChange={(v) => v && onMatchChange(v as Match)}
          disabled={selectedIds.length < 2}
          title={selectedIds.length < 2 ? "Select two or more people to combine them" : undefined}
        >
          <ToggleGroupItem value="or" title="Talks any of them go to">
            Any (OR)
          </ToggleGroupItem>
          <ToggleGroupItem value="and" title="Talks all of them go to">
            All (AND)
          </ToggleGroupItem>
        </ToggleGroup>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          size="sm"
          aria-pressed={selectedIds.length === 0}
          className={cn("h-8", selectedIds.length === 0 && on)}
          onClick={() => onChange([])}
        >
          Everyone
        </Button>
        {people.map((p) => {
          const active = selectedIds.includes(p.id);
          return (
            <Button
              key={p.id}
              variant="outline"
              size="sm"
              aria-pressed={active}
              className={cn(chip, "max-w-full", active && on)}
              onClick={() => toggle(p.id)}
            >
              <PersonAvatar person={p} className="size-6 ring-0" />
              <span className="min-w-0 truncate">
                {p.name}
                {p.is_me && <span className="text-muted-foreground"> (you)</span>}
              </span>
              <Badge variant={active ? "default" : "secondary"} className="tabular-nums" title={`${p.talk_ids.length} talks picked`}>
                {p.talk_ids.length}
              </Badge>
            </Button>
          );
        })}
      </div>
    </section>
  );
}
