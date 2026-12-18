import { Check, Moon, Star } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Swatch } from "@/components/multi-select";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { findBands, formatDuration, type Band, type BandKind } from "@/lib/bands";
import { useHalfnarp } from "@/hooks/use-halfnarp";
import { useNow } from "@/lib/now";
import { conferenceDays, conferenceMinute, formatDay, formatTime, KIND_ORDER, type Talk, type TrackInfo } from "@/lib/talks";
import { cn } from "@/lib/utils";

/** 3.5px per minute: a 40 min talk is 136px tall, enough for the track badge, a four-line title and the time. */
const PX_PER_MIN = 3.5;
/** Room above the first and below the last hour line, so their labels are never clipped. */
const PAD = 12;

interface ScheduleGridProps {
  talks: Talk[];
  roomNames: Map<string, string>;
  renderTalk: (talk: Talk, heightPx: number) => ReactNode;
  /** The talks overlaps and free time are computed from (your picks, or the team's matches). */
  isFocus: (talk: Talk) => boolean;
  /** Bands drawn across all rooms (overlapping talks, free time). Each gets a header switch if it has `onChange`. */
  highlights: BandToggle[];
  /** Right-aligned controls in the top bar, e.g. the day filter. */
  toolbarEnd?: ReactNode;
}

export interface BandToggle {
  kind: BandKind;
  on: boolean;
  /** Without it the band is always shown and has no switch. */
  onChange?: (on: boolean) => void;
}

const BAND_LABEL = { overlap: "Show overlaps", free: "Show free time" } as const;

const BAND_STYLE = {
  overlap: { band: "bg-red-500/10 border-red-500/50", bar: "bg-red-500", swatch: "#ef4444" },
  free: { band: "bg-emerald-500/10 border-emerald-500/50 border-dashed", bar: "bg-emerald-500", swatch: "#10b981" },
} as const;

/** Height of the sticky app header, so the room row can stick right below it. */
function useAppHeaderHeight() {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const el = document.querySelector<HTMLElement>("[data-app-header]");
    if (!el) return;
    const ro = new ResizeObserver(() => setHeight(el.offsetHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return height;
}

/** Events longer than this (multi-day CTFs, all-day meetups) stay in the list; in the grid they'd stretch every day. */
const MAX_GRID_MIN = 12 * 60;
/** Narrowest a lane may get when events in one column overlap (assembly / self-organized columns). */
const MIN_LANE_PX = 130;
const MIN_COL_PX = 192;

/**
 * Side-by-side lanes for events that overlap in the same column: each talk gets a lane and the number
 * of lanes of its group of overlapping talks, so the group shares the column width.
 */
function assignLanes(talks: Talk[]): Map<string, { lane: number; lanes: number }> {
  const out = new Map<string, { lane: number; lanes: number }>();
  const sorted = [...talks].sort((a, b) => a.minuteOfDay! - b.minuteOfDay! || b.durationMin - a.durationMin);
  let group: Talk[] = [];
  let laneEnds: number[] = [];
  let groupEnd = -Infinity;
  const close = () => {
    for (const t of group) out.get(t.key)!.lanes = laneEnds.length;
    group = [];
    laneEnds = [];
  };
  for (const t of sorted) {
    const start = t.minuteOfDay!;
    const end = start + t.durationMin;
    if (start >= groupEnd) close();
    let lane = laneEnds.findIndex((e) => e <= start);
    if (lane === -1) lane = laneEnds.push(end) - 1;
    else laneEnds[lane] = end;
    out.set(t.key, { lane, lanes: 1 });
    group.push(t);
    groupEnd = Math.max(groupEnd, end);
  }
  close();
  return out;
}

const hh = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:00`;

/** One conference day inside the grid: its own hour range, stacked below the previous day. */
interface DaySegment {
  day: string;
  label: string;
  /** Minutes of the day, rounded to full hours. */
  from: number;
  to: number;
  /** Pixel offset of the segment (including the night row and day header) inside the grid body. */
  top: number;
  height: number;
  /** Pixels above the first hour: the night row (if any) plus the day header. */
  head: number;
  /** The skipped hours since the previous day's last talk, as clock minutes. Null for the first day. */
  night: { from: number; to: number } | null;
  talks: Talk[];
  bands: Band[];
}

/** Height of the "Day 1 · Sun 27 Dec" row that starts each day when several days are shown. */
const DAY_HEAD = 36;
/** Height of the row between two days that says the night hours without talks are hidden. */
const NIGHT_ROW = 32;
const NIGHT_STRIPES =
  "repeating-linear-gradient(135deg, transparent 0 8px, color-mix(in oklab, var(--muted) 60%, transparent) 8px 16px)";

/**
 * Rooms as columns, time flowing down. One day, or several days stacked into one continuous
 * schedule: each day only spans its own hours (nights without talks are skipped) and starts with a day row.
 * Only the page scrolls vertically. The grid scrolls sideways when the rooms don't fit,
 * and the room header sticks below the app header, following the sideways scroll.
 */
export function ScheduleGrid({ talks, roomNames, renderTalk, isFocus, highlights, toolbarEnd }: ScheduleGridProps) {
  const { talks: allTalks, config } = useHalfnarp();
  const headerTop = useAppHeaderHeight();
  const headRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const jumpedToNow = useRef(false);
  const now = useNow();
  const switchId = useId();
  const dayNumbers = useMemo(() => new Map(conferenceDays(allTalks).map((d, i) => [d, i + 1])), [allTalks]);

  const layout = useMemo(() => {
    const placed = talks.filter((t) => t.minuteOfDay !== null && t.day !== null && t.durationMin <= MAX_GRID_MIN);
    if (placed.length === 0) return null;
    // Stages first, then assembly stages, then the shared assembly and self-organized columns.
    const rank = new Map<string, number>();
    for (const t of placed) {
      const r = t.roomKey ?? "?";
      rank.set(r, Math.max(rank.get(r) ?? 0, KIND_ORDER[t.kind] + (r.startsWith("col:") ? 10 : 0)));
    }
    const rooms = [...rank.keys()].sort(
      (a, b) => rank.get(a)! - rank.get(b)! || (roomNames.get(a) ?? a).localeCompare(roomNames.get(b) ?? b, undefined, { numeric: true }),
    );
    const days = [...new Set(placed.map((t) => t.day!))].sort();
    const multi = days.length > 1;
    let top = 0;
    let prevEnd: number | null = null;
    const segments = days.map((day): DaySegment => {
      const inDay = placed.filter((t) => t.day === day);
      const from = Math.floor(Math.min(...inDay.map((t) => t.minuteOfDay!)) / 60) * 60;
      const to = Math.ceil(Math.max(...inDay.map((t) => t.minuteOfDay! + t.durationMin)) / 60) * 60;
      // Late talks count to the previous day with minutes past 24:00, so the previous day's end is in clock time modulo a day.
      const night = prevEnd === null ? null : { from: prevEnd % 1440, to: from };
      prevEnd = to;
      const head = (multi ? DAY_HEAD : 0) + (night ? NIGHT_ROW : 0);
      const height = head + (to - from) * PX_PER_MIN + 2 * PAD;
      const bands = findBands(
        inDay.filter(isFocus).map((t) => ({ start: t.minuteOfDay!, end: t.minuteOfDay! + t.durationMin })),
      );
      const n = dayNumbers.get(day);
      const seg = { day, label: `${n ? `Day ${n} · ` : ""}${formatDay(day)}`, from, to, top, height, head, night, talks: inDay, bands };
      top += height;
      return seg;
    });
    // Lanes per column and day; a column gets wider when it has to fit several lanes.
    const lanes = new Map<string, { lane: number; lanes: number }>();
    const width = new Map<string, number>();
    for (const r of rooms) {
      let most = 1;
      for (const seg of segments) {
        for (const [key, l] of assignLanes(seg.talks.filter((t) => (t.roomKey ?? "?") === r))) {
          lanes.set(key, l);
          most = Math.max(most, l.lanes);
        }
      }
      width.set(r, Math.max(MIN_COL_PX, most * MIN_LANE_PX));
    }
    return { rooms, segments, multi, height: top, lanes, width };
  }, [talks, roomNames, isFocus, dayNumbers]);

  // The "now" line: only while the current moment falls inside one of the shown days' hours.
  const nowAt = conferenceMinute(now, config.timezone);
  const nowSeg = layout?.segments.find((s) => s.day === nowAt.day && s.from <= nowAt.minuteOfDay && nowAt.minuteOfDay <= s.to);
  const nowY = nowSeg ? nowSeg.top + nowSeg.head + PAD + (nowAt.minuteOfDay - nowSeg.from) * PX_PER_MIN : null;

  // Once per visit, put the line a third down the screen. Before paint and without animation, so the page opens there.
  useLayoutEffect(() => {
    if (nowY === null || jumpedToNow.current || !bodyRef.current) return;
    jumpedToNow.current = true;
    const lineTop = bodyRef.current.getBoundingClientRect().top + window.scrollY + nowY;
    window.scrollTo({ top: Math.max(0, lineTop - window.innerHeight / 3), behavior: "instant" });
  }, [nowY]);

  if (!layout) return <p className="py-12 text-center text-muted-foreground">No talks scheduled.</p>;

  const { rooms, segments, multi, height, lanes, width } = layout;
  const allBands = segments.flatMap((s) => s.bands);
  const shownKinds = new Set(highlights.filter((h) => h.on).map((h) => h.kind));
  const summaryOf = (kind: BandKind) => {
    const of = allBands.filter((b) => b.kind === kind);
    if (kind === "overlap") return of.length === 0 ? null : `${of.length} overlapping time ${of.length === 1 ? "slot" : "slots"}`;
    const total = of.reduce((sum, b) => sum + b.to - b.from, 0);
    return of.length === 0 ? "No free time" : `${formatDuration(total)} free in ${of.length} ${of.length === 1 ? "slot" : "slots"}`;
  };
  // A toolbar item per band: its switch (if any) and, while shown, a summary. Always-on bands without news are left out.
  const items = highlights
    .map((h) => ({ ...h, summary: h.on ? summaryOf(h.kind) : null }))
    .filter((h) => h.onChange || h.summary);
  /** Pixel position of minute `m` of a segment's day. */
  const y = (seg: DaySegment, m: number) => seg.top + seg.head + PAD + (m - seg.from) * PX_PER_MIN;
  const col = "flex-1 basis-0";

  return (
    <div className="rounded-lg border bg-card/40">
      <div className="sticky z-20 rounded-t-lg border-b bg-background/95 backdrop-blur" style={{ top: headerTop }}>
        {(items.length > 0 || toolbarEnd) && (
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 border-b px-3 py-1.5 text-xs">
            {items.map((h) => (
              <div key={h.kind} className="flex items-center gap-2">
                {h.onChange && (
                  <>
                    <Switch id={`${switchId}-${h.kind}`} size="sm" checked={h.on} onCheckedChange={h.onChange} />
                    <Label htmlFor={`${switchId}-${h.kind}`} className="cursor-pointer text-xs font-normal">
                      {BAND_LABEL[h.kind]}
                    </Label>
                  </>
                )}
                {h.summary && (
                  <span className="flex items-center gap-1.5 text-muted-foreground">
                    <Swatch color={BAND_STYLE[h.kind].swatch} />
                    {h.summary}
                  </span>
                )}
              </div>
            ))}
            {toolbarEnd && <div className="ml-auto">{toolbarEnd}</div>}
          </div>
        )}
        <div ref={headRef} className="overflow-hidden">
          <div className="flex min-w-fit">
            <div className="w-14 shrink-0" />
            {rooms.map((r) => (
              <div key={r} className={cn(col, "truncate border-l border-transparent px-2 py-2 text-sm font-semibold")} style={{ minWidth: width.get(r), flexGrow: width.get(r)! / MIN_COL_PX }}>
                {roomNames.get(r) ?? (r === "?" ? "No room" : r)}
              </div>
            ))}
          </div>
        </div>
      </div>
      <div
        ref={bodyRef}
        className="overflow-x-auto overflow-y-hidden"
        onScroll={(e) => {
          if (headRef.current) headRef.current.scrollLeft = e.currentTarget.scrollLeft;
        }}
      >
        <div className="relative flex min-w-fit" style={{ height }}>
          {segments.map((seg) => {
            const hours = Array.from({ length: (seg.to - seg.from) / 60 + 1 }, (_, i) => seg.from + i * 60);
            return (
              <div key={seg.day}>
                {seg.night && (
                  <div
                    className="absolute right-0 left-0 z-10 flex items-center justify-center gap-2 border-t text-xs text-muted-foreground"
                    style={{ top: seg.top, height: NIGHT_ROW, background: NIGHT_STRIPES }}
                  >
                    <Moon className="size-3.5" />
                    <span className="font-mono">
                      {hh(seg.night.from)}–{hh(seg.night.to)}
                    </span>
                    <span>No talks, night hours hidden</span>
                  </div>
                )}
                {multi && (
                  <div
                    className="absolute right-0 left-0 z-10 flex items-center border-y bg-muted/60 px-3 text-sm font-semibold"
                    style={{ top: seg.top + (seg.night ? NIGHT_ROW : 0), height: DAY_HEAD }}
                  >
                    {seg.label}
                  </div>
                )}
                {hours.map((m, i) => (
                  <div key={m}>
                    <div
                      className="absolute left-0 w-12 -translate-y-1/2 text-right font-mono text-[11px] text-muted-foreground"
                      style={{ top: y(seg, m) }}
                    >
                      {hh(m)}
                    </div>
                    <div className="pointer-events-none absolute right-0 left-14 border-t border-border/70" style={{ top: y(seg, m) }} />
                    {i < hours.length - 1 && (
                      <div
                        className="pointer-events-none absolute right-0 left-14 border-t border-dashed border-border/30"
                        style={{ top: y(seg, m + 30) }}
                      />
                    )}
                  </div>
                ))}
                {seg.bands
                  .filter((b) => shownKinds.has(b.kind))
                  .map((b) => (
                    <div key={`${b.kind}-${b.from}`} className="pointer-events-none">
                      <div
                        className={cn("absolute right-0 left-14 border-y", BAND_STYLE[b.kind].band)}
                        style={{ top: y(seg, b.from), height: (b.to - b.from) * PX_PER_MIN }}
                      />
                      <div
                        className={cn("pointer-events-auto absolute left-1 w-1 rounded-full", BAND_STYLE[b.kind].bar)}
                        style={{ top: y(seg, b.from), height: (b.to - b.from) * PX_PER_MIN }}
                        title={`${b.kind === "overlap" ? "Overlap" : "Free"} · ${formatDuration(b.to - b.from)}`}
                      />
                    </div>
                  ))}
              </div>
            );
          })}
          {nowY !== null && (
            <div className="pointer-events-none absolute right-0 left-0 z-10" style={{ top: nowY }}>
              <div className="absolute right-0 left-14 border-t-2 border-red-500" />
              <div className="absolute left-14 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-red-500" />
              <div className="absolute left-0.5 -translate-y-1/2 rounded bg-red-500 px-1 font-mono text-[11px] leading-4 font-semibold text-white">
                {formatTime(now, config.timezone)}
              </div>
            </div>
          )}
          <div className="w-14 shrink-0" />
          {rooms.map((r) => (
            <div key={r} className={cn(col, "relative border-l border-border/60")} style={{ minWidth: width.get(r), flexGrow: width.get(r)! / MIN_COL_PX }}>
              {segments.flatMap((seg) =>
                seg.talks
                  .filter((t) => (t.roomKey ?? "?") === r)
                  .map((t) => {
                    const h = t.durationMin * PX_PER_MIN - 4;
                    const { lane, lanes: n } = lanes.get(t.key) ?? { lane: 0, lanes: 1 };
                    // Lanes split the column (minus the 4px outer margin) evenly, with a 4px gap between them.
                    const left = `calc(${(lane / n) * 100}% + 4px)`;
                    const w = `calc(${100 / n}% - 8px)`;
                    return (
                      <div key={t.key} className="absolute" style={{ top: y(seg, t.minuteOfDay!) + 2, height: h, left, width: w }}>
                        {renderTalk(t, h)}
                      </div>
                    );
                  }),
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

interface ScheduleBlockProps {
  height: number;
  track: TrackInfo | undefined;
  time: string;
  title: string;
  /** Shown top-right next to the track badge, e.g. who is going. */
  badges?: ReactNode;
  selected?: boolean;
  /** Starred pick: the one to keep when this slot clashes with another pick. */
  favourite?: boolean;
  dimmed?: boolean;
  onClick: () => void;
}

const LINE = 18; // text-[13px] leading-[18px]
const TIME_ROW = 16 + 4; // text-[11px] leading-4, plus the gap above it

/**
 * One talk in the grid, styled like the list view's cards: track badge, title, time.
 * The title wraps over as many lines as the slot allows; speakers and abstract live in the details dialog.
 */
export function ScheduleBlock({ height, track, time, title, badges, selected, favourite, dimmed, onClick }: ScheduleBlockProps) {
  // Budget the slot: padding (2*8) + badge row (24) + gap (4), then the title, then the time if it still fits.
  const room = height - 16 - 24 - 4;
  const titleLines = Math.max(1, Math.min(6, Math.floor((room - TIME_ROW) / LINE)));
  const showTime = room - titleLines * LINE >= TIME_ROW;

  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex h-full w-full flex-col gap-1 overflow-hidden rounded-xl border bg-card p-2 text-left text-card-foreground shadow-sm transition-colors hover:bg-muted",
        dimmed && "opacity-35",
        selected && "border-primary ring-1 ring-primary",
      )}
    >
      <div className="flex h-6 shrink-0 items-center gap-1.5">
        {track && (
          <Badge variant="outline" className="min-w-0 shrink gap-1.5">
            <Swatch color={track.color} />
            <span className="truncate">{track.name}</span>
          </Badge>
        )}
        <span className="ml-auto flex shrink-0 items-center gap-1.5">
          {favourite && <Star className="size-3.5 fill-amber-400 text-amber-400" />}
          {selected && <Check className="size-3.5 text-primary" strokeWidth={3} />}
          {badges}
        </span>
      </div>
      <div
        className="shrink-0 overflow-hidden text-[13px] leading-[18px] font-semibold [display:-webkit-box] [-webkit-box-orient:vertical]"
        style={{ WebkitLineClamp: titleLines }}
      >
        {title}
      </div>
      {showTime && <div className="font-mono text-[11px] leading-4 text-muted-foreground">{time}</div>}
    </button>
  );
}
