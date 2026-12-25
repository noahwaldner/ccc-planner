/**
 * Time logic shared by the web app and the public API (/api/v1), so both agree on what counts as a
 * conference day, an overlap and free time.
 */

/** Late-night talks (before this hour) belong to the previous conference day, like the original. */
export const DAY_START_HOUR = 6;

/**
 * One formatter per (kind, timezone). Creating an Intl.DateTimeFormat is far slower than using one: building
 * a new one per call made the first schedule render take ~0.4 s on a phone-speed CPU (~1,300 calls).
 */
const formatters = new Map<string, Intl.DateTimeFormat>();
function formatter(kind: "parts" | "time", timeZone: string): Intl.DateTimeFormat {
  const key = `${kind}|${timeZone}`;
  let f = formatters.get(key);
  if (!f) {
    f =
      kind === "parts"
        ? new Intl.DateTimeFormat("en-CA", {
            timeZone,
            year: "numeric",
            month: "2-digit",
            day: "2-digit",
            hour: "2-digit",
            minute: "2-digit",
            hourCycle: "h23",
          })
        : new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit" });
    formatters.set(key, f);
  }
  return f;
}

function zonedParts(date: Date, timeZone: string) {
  const parts = formatter("parts", timeZone).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "00";
  return { y: get("year"), m: get("month"), d: get("day"), hour: Number(get("hour")), minute: Number(get("minute")) };
}

function previousDay(ymd: string): string {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/** Conference day and minute of a moment, with the after-midnight rule (minuteOfDay can exceed 1440). */
export function conferenceMinute(date: Date, timeZone: string): { day: string; minuteOfDay: number } {
  const p = zonedParts(date, timeZone);
  let day = `${p.y}-${p.m}-${p.d}`;
  let minuteOfDay = p.hour * 60 + p.minute;
  if (p.hour < DAY_START_HOUR) {
    day = previousDay(day);
    minuteOfDay += 24 * 60;
  }
  return { day, minuteOfDay };
}

/** "HH:MM" in the conference timezone. */
export function formatTime(date: Date, timeZone: string): string {
  return formatter("time", timeZone).format(date);
}

export type BandKind = "overlap" | "free";

export interface Band {
  kind: BandKind;
  /** Same unit as the intervals passed in (minutes of the day in the UI, epoch minutes in the API). */
  from: number;
  to: number;
}

/** Shorter gaps are just the changeover between two talks, not free time. */
export const MIN_FREE_MIN = 20;

/**
 * Time ranges where two or more of the given talks run at once ("overlap"),
 * and gaps of at least `minFree` minutes between the first start and the last end with none ("free").
 */
export function findBands(intervals: { start: number; end: number }[], minFree = MIN_FREE_MIN): Band[] {
  if (intervals.length === 0) return [];
  const points = [...new Set(intervals.flatMap((i) => [i.start, i.end]))].sort((a, b) => a - b);
  const bands: Band[] = [];
  for (let k = 0; k < points.length - 1; k++) {
    const from = points[k];
    const to = points[k + 1];
    const running = intervals.filter((i) => i.start < to && i.end > from).length;
    const kind = running >= 2 ? "overlap" : running === 0 ? "free" : null;
    if (!kind) continue;
    const last = bands.at(-1);
    if (last && last.kind === kind && last.to === from) last.to = to;
    else bands.push({ kind, from, to });
  }
  return bands.filter((b) => b.kind === "overlap" || b.to - b.from >= minFree);
}

/** A span where two or more intervals run at once, with the intervals involved. */
export interface Conflict<T> {
  from: number;
  to: number;
  /** Everything running during `from`–`to`, in the order it was passed in. */
  items: T[];
}

/** The overlap bands, each with the intervals that run during it: the "these clash" list. */
export function findConflicts<T extends { start: number; end: number }>(items: T[]): Conflict<T>[] {
  return findBands(items)
    .filter((b) => b.kind === "overlap")
    .map((b) => ({ from: b.from, to: b.to, items: items.filter((i) => i.start < b.to && i.end > b.from) }));
}
