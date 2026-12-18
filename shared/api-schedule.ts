/**
 * Pure functions behind /api/v1: halfnarp JSON -> API talks, conflicts and free slots.
 * No Worker or D1 access here, so it's covered by plain unit tests.
 */
import { durationMinutes, htmlToText, parseStart } from "./ics";
import { conferenceMinute, findBands, formatTime, MIN_FREE_MIN } from "./schedule";
import type { ApiConflict, ApiFreeSlot, ApiTalk, AppConfig, HalfnarpTalk, TeamPerson } from "./types";

export interface ScheduleContext {
  timezone: string;
  tracks: AppConfig["tracks"];
  rooms: AppConfig["rooms"];
}

/** An API talk plus the timestamps the calculations need. */
export interface TimedTalk {
  talk: ApiTalk;
  key: string;
  startMs: number | null;
  endMs: number | null;
}

export function toApiTalks(raw: HalfnarpTalk[], ctx: ScheduleContext, picked?: Set<string>): TimedTalk[] {
  return raw.map((t) => {
    const start = parseStart(t.start_time);
    const durationMin = durationMinutes(t.duration);
    const end = start ? new Date(start.getTime() + durationMin * 60_000) : null;
    const roomKey = t.room_id == null || t.room_id === "room_unknown" ? null : String(t.room_id);
    const trackKey = t.track_id == null ? null : String(t.track_id);
    const key = String(t.event_id);
    const talk: ApiTalk = {
      id: t.event_id,
      title: t.title,
      speakers: t.speaker_names ?? "",
      abstract: htmlToText(t.abstract ?? ""),
      language: (t.language ?? "").toLowerCase(),
      track: trackKey ? (ctx.tracks[trackKey]?.name ?? t.track_name ?? `Track ${trackKey}`) : null,
      room: t.location ?? (roomKey ? (ctx.rooms[roomKey] ?? t.room_name ?? roomKey) : null),
      day: start ? conferenceMinute(start, ctx.timezone).day : null,
      start: start?.toISOString() ?? null,
      end: end?.toISOString() ?? null,
      start_local: start ? formatTime(start, ctx.timezone) : null,
      end_local: end ? formatTime(end, ctx.timezone) : null,
      duration_min: durationMin,
      kind: t.kind ?? "curated",
    };
    if (picked) talk.picked = picked.has(key);
    return { talk, key, startMs: start?.getTime() ?? null, endMs: end?.getTime() ?? null };
  });
}

export interface TalkFilter {
  q?: string;
  track?: string;
  day?: string;
  language?: string;
  picked?: boolean;
  scheduled?: boolean;
  /** Comma-separated kinds to keep ("curated,sos"); empty = all. */
  kind?: string;
}

export function filterTalks(talks: TimedTalk[], f: TalkFilter): TimedTalk[] {
  const q = f.q?.toLowerCase();
  const track = f.track?.toLowerCase();
  const kinds = f.kind ? new Set(f.kind.toLowerCase().split(",").map((k) => k.trim()).filter(Boolean)) : null;
  return talks.filter(({ talk, startMs }) => {
    if (q && ![talk.title, talk.speakers, talk.abstract ?? "", talk.track ?? ""].some((s) => s.toLowerCase().includes(q))) {
      return false;
    }
    if (track && !(talk.track ?? "").toLowerCase().includes(track)) return false;
    if (f.day && talk.day !== f.day) return false;
    if (kinds?.size && !kinds.has(talk.kind)) return false;
    if (f.language && talk.language !== f.language.toLowerCase()) return false;
    if (f.picked !== undefined && talk.picked !== f.picked) return false;
    if (f.scheduled !== undefined && (startMs !== null) !== f.scheduled) return false;
    return true;
  });
}

export const byStart = (a: TimedTalk, b: TimedTalk) =>
  (a.startMs ?? Infinity) - (b.startMs ?? Infinity) || a.talk.title.localeCompare(b.talk.title);

const MINUTE = 60_000;
const toMinutes = (ms: number) => Math.round(ms / MINUTE);

function span(fromMin: number, toMin: number, timezone: string) {
  const from = new Date(fromMin * MINUTE);
  const to = new Date(toMin * MINUTE);
  return {
    start: from.toISOString(),
    end: to.toISOString(),
    start_local: formatTime(from, timezone),
    end_local: formatTime(to, timezone),
  };
}

function groupByDay(talks: TimedTalk[]): Map<string, TimedTalk[]> {
  const days = new Map<string, TimedTalk[]>();
  for (const t of talks) {
    if (!t.talk.day || t.startMs === null) continue;
    days.set(t.talk.day, [...(days.get(t.talk.day) ?? []), t]);
  }
  return new Map([...days].sort(([a], [b]) => a.localeCompare(b)));
}

/** Spans where two or more of my picks run at once, with the picks involved and who else picked them. */
export function findConflicts(picks: TimedTalk[], team: TeamPerson[], timezone: string): ApiConflict[] {
  const othersByTalk = new Map<string, string[]>();
  for (const person of team) {
    if (person.is_me) continue;
    for (const id of person.talk_ids) othersByTalk.set(String(id), [...(othersByTalk.get(String(id)) ?? []), person.name]);
  }

  const conflicts: ApiConflict[] = [];
  for (const [day, talks] of groupByDay(picks)) {
    const intervals = talks.map((t) => ({ start: toMinutes(t.startMs!), end: toMinutes(t.endMs!) }));
    for (const band of findBands(intervals)) {
      if (band.kind !== "overlap") continue;
      const involved = talks
        .filter((t) => toMinutes(t.startMs!) < band.to && toMinutes(t.endMs!) > band.from)
        .sort(byStart)
        .map((t) => ({ ...t.talk, team: othersByTalk.get(t.key) ?? [] }));
      conflicts.push({ day, ...span(band.from, band.to, timezone), overlap_min: band.to - band.from, talks: involved });
    }
  }
  return conflicts;
}

/**
 * Gaps of at least `minFree` minutes in my day, from the day's first talk to its last (so a day without
 * picks is one big slot), each with the unpicked talks that fit completely.
 */
export function findFreeSlots(
  all: TimedTalk[],
  pickedKeys: Set<string>,
  timezone: string,
  { day, minFree = MIN_FREE_MIN }: { day?: string; minFree?: number } = {},
): ApiFreeSlot[] {
  const slots: ApiFreeSlot[] = [];
  for (const [d, talks] of groupByDay(all)) {
    if (day && d !== day) continue;
    const dayStart = Math.min(...talks.map((t) => toMinutes(t.startMs!)));
    const dayEnd = Math.max(...talks.map((t) => toMinutes(t.endMs!)));
    const mine = talks.filter((t) => pickedKeys.has(t.key));
    // Zero-length markers at the day's edges make findBands report the time before the first and after the last pick.
    const intervals = [
      { start: dayStart, end: dayStart },
      ...mine.map((t) => ({ start: toMinutes(t.startMs!), end: toMinutes(t.endMs!) })),
      { start: dayEnd, end: dayEnd },
    ];
    for (const band of findBands(intervals, minFree)) {
      if (band.kind !== "free") continue;
      const fits = talks
        .filter((t) => !pickedKeys.has(t.key) && toMinutes(t.startMs!) >= band.from && toMinutes(t.endMs!) <= band.to)
        .sort(byStart)
        .map((t) => t.talk);
      slots.push({ day: d, ...span(band.from, band.to, timezone), free_min: band.to - band.from, fits });
    }
  }
  return slots;
}
