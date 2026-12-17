import { findConflicts } from "@shared/schedule";
import type { Talk } from "./talks";

export { type Band, type BandKind, type Conflict, findBands, findConflicts, MIN_FREE_MIN } from "@shared/schedule";

export function formatDuration(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h && m ? `${h}h ${m}m` : h ? `${h}h` : `${m}m`;
}

export interface TalkConflict {
  /** Conference day, "YYYY-MM-DD". */
  day: string;
  /** Minutes of the day (can exceed 1440 for after-midnight talks). */
  from: number;
  to: number;
  /** The talks that run at once here, earliest first. */
  talks: Talk[];
}

/**
 * Overlaps among my own picks, grouped per conference day: each entry is a span where two or more
 * of the picks run at once, with the talks involved. Unscheduled talks are ignored.
 */
export function dayConflicts(talks: Talk[]): TalkConflict[] {
  const byDay = new Map<string, Talk[]>();
  for (const t of talks) {
    if (t.day === null || t.minuteOfDay === null) continue;
    byDay.set(t.day, [...(byDay.get(t.day) ?? []), t]);
  }
  return [...byDay.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .flatMap(([day, inDay]) =>
      findConflicts(inDay.map((t) => ({ start: t.minuteOfDay!, end: t.minuteOfDay! + t.durationMin, talk: t }))).map(
        (c) => ({
          day,
          from: c.from,
          to: c.to,
          talks: c.items.sort((a, b) => a.start - b.start).map((i) => i.talk),
        }),
      ),
    );
}

/**
 * The talks that conflict with a favourite: picked, not starred, and running at the same time as
 * something starred. These are the ones to drop first, so the UI fades them out.
 */
export function clashLosers(conflicts: TalkConflict[], favourites: { has: (key: string) => boolean }): Set<string> {
  const out = new Set<string>();
  for (const c of conflicts) {
    if (!c.talks.some((t) => favourites.has(t.key))) continue;
    for (const t of c.talks) if (!favourites.has(t.key)) out.add(t.key);
  }
  return out;
}
