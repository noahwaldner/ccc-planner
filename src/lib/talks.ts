import { durationMinutes, parseStart } from "@shared/ics";
import { conferenceMinute } from "@shared/schedule";
import type { AppConfig, HalfnarpTalk, TalkId } from "@shared/types";

export { conferenceMinute, formatTime } from "@shared/schedule";

export interface Talk {
  /** String form of event_id; used for keys and set membership. */
  key: string;
  /** The id exactly as the API sent it, so we send it back unchanged. */
  rawId: TalkId;
  title: string;
  speakers: string;
  abstract: string;
  language: string;
  trackKey: string;
  roomKey: string | null;
  roomName: string | null;
  start: Date | null;
  end: Date | null;
  durationMin: number;
  /** "YYYY-MM-DD" conference day (after-midnight talks count to the previous day). */
  day: string | null;
  /** Minutes since 00:00 of `day`, can exceed 1440 for late-night talks. */
  minuteOfDay: number | null;
}

export interface TrackInfo {
  key: string;
  name: string;
  color: string;
}

const FALLBACK_COLORS = ["#f97316", "#84cc16", "#14b8a6", "#6366f1", "#d946ef", "#eab308", "#0ea5e9", "#f43f5e"];

/** Halfnarp abstracts can contain HTML. Render them as plain text only. */
function stripHtml(html: string): string {
  if (!html) return "";
  const doc = new DOMParser().parseFromString(html, "text/html");
  return (doc.body.textContent ?? "").replace(/\s+/g, " ").trim();
}

export function normalizeTalks(raw: HalfnarpTalk[], config: AppConfig): Talk[] {
  return raw.map((t) => {
    const start = parseStart(t.start_time);
    const durationMin = durationMinutes(t.duration);
    let day: string | null = null;
    let minuteOfDay: number | null = null;
    if (start) ({ day, minuteOfDay } = conferenceMinute(start, config.timezone));
    const roomKey = t.room_id == null || t.room_id === "room_unknown" ? null : String(t.room_id);
    return {
      key: String(t.event_id),
      rawId: t.event_id,
      title: t.title,
      speakers: t.speaker_names ?? "",
      abstract: stripHtml(t.abstract ?? ""),
      language: (t.language ?? "").toLowerCase(),
      trackKey: t.track_id == null ? "other" : String(t.track_id),
      roomKey,
      roomName: roomKey ? (config.rooms[roomKey] ?? t.room_name ?? roomKey) : null,
      start,
      end: start ? new Date(start.getTime() + durationMin * 60_000) : null,
      durationMin,
      day,
      minuteOfDay,
    };
  });
}

export function buildTracks(talks: Talk[], raw: HalfnarpTalk[], config: AppConfig): TrackInfo[] {
  const nameFromData = new Map<string, string>();
  for (const t of raw) if (t.track_id != null && t.track_name) nameFromData.set(String(t.track_id), t.track_name);

  const keys = [...new Set(talks.map((t) => t.trackKey))];
  const tracks = keys.map((key, i) => ({
    key,
    name:
      config.tracks[key]?.name ?? nameFromData.get(key) ?? (key === "other" ? "Other" : `Track ${key}`),
    color: config.tracks[key]?.color ?? FALLBACK_COLORS[i % FALLBACK_COLORS.length],
  }));
  return tracks.sort((a, b) => a.name.localeCompare(b.name));
}

export function isScheduled(talks: Talk[]): boolean {
  return talks.some((t) => t.start !== null);
}

export function conferenceDays(talks: Talk[]): string[] {
  return [...new Set(talks.map((t) => t.day).filter((d): d is string => d !== null))].sort();
}

export function formatDay(day: string): string {
  return new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(
    new Date(`${day}T12:00:00Z`),
  );
}

export function matchesFilter(talk: Talk, query: string, trackName: string): boolean {
  if (!query) return true;
  const q = query.toLowerCase();
  return (
    talk.title.toLowerCase().includes(q) ||
    talk.speakers.toLowerCase().includes(q) ||
    talk.abstract.toLowerCase().includes(q) ||
    trackName.toLowerCase().includes(q)
  );
}
