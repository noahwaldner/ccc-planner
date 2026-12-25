import { durationMinutes, parseStart } from "@shared/ics";
import { conferenceMinute } from "@shared/schedule";
import { SOS_TRACK } from "@shared/extras";
import type { AppConfig, HalfnarpTalk, TalkId, TalkKind } from "@shared/types";

export { conferenceMinute, formatTime } from "@shared/schedule";

export interface Talk {
  /** String form of event_id; used for keys and set membership. */
  key: string;
  /** The id exactly as the API sent it, so we send it back unchanged. */
  rawId: TalkId;
  title: string;
  /** Curated Fahrplan talk, assembly event or self-organized session. */
  kind: TalkKind;
  speakers: string;
  abstract: string;
  language: string;
  trackKey: string;
  /** Schedule column: the stage, or one shared column for all assembly events / all SOS without a stage. */
  roomKey: string | null;
  roomName: string | null;
  /** Where it happens, for display: the stage, or the location the organisers gave. */
  location: string | null;
  /** Event page on the hub, when known. */
  url: string | null;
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
  /** Curated tracks, one track per assembly, and one for all self-organized sessions. */
  kind: TalkKind;
}

/** Curated first, then assemblies, then self-organized sessions (tracks, columns, lists). */
export const KIND_ORDER: Record<TalkKind, number> = { curated: 0, assembly: 1, sos: 2 };

const FALLBACK_COLORS = ["#f97316", "#84cc16", "#14b8a6", "#6366f1", "#d946ef", "#eab308", "#0ea5e9", "#f43f5e"];

/** Halfnarp abstracts can contain HTML. Render them as plain text only. */
function stripHtml(html: string): string {
  if (!html) return "";
  // No tags or entities: nothing to parse (most abstracts; a DOMParser per talk adds up over ~1,000 talks).
  if (!/[<&]/.test(html)) return html.replace(/\s+/g, " ").trim();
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
    const roomName = roomKey ? (config.rooms[roomKey] ?? t.room_name ?? roomKey) : null;
    return {
      key: String(t.event_id),
      rawId: t.event_id,
      title: t.title,
      kind: t.kind ?? "curated",
      speakers: t.speaker_names ?? "",
      abstract: stripHtml(t.abstract ?? ""),
      language: (t.language ?? "").toLowerCase(),
      trackKey: t.track_id == null ? "other" : String(t.track_id),
      roomKey,
      roomName,
      location: t.location ?? roomName,
      // Rendered as a link: only http(s), never javascript: or the like from upstream data.
      url: t.url && /^https?:\/\//i.test(t.url) ? t.url : null,
      start,
      end: start ? new Date(start.getTime() + durationMin * 60_000) : null,
      durationMin,
      day,
      minuteOfDay,
    };
  });
}

/** A stable muted color per assembly (there are dozens, more than a hand-picked palette). */
function assemblyColor(key: string): string {
  let h = 0;
  for (const c of key) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return `oklch(0.68 0.09 ${h % 360})`;
}

const SOS_COLOR = "#94a3b8";

export function buildTracks(talks: Talk[], raw: HalfnarpTalk[], config: AppConfig): TrackInfo[] {
  const nameFromData = new Map<string, string>();
  const colorFromData = new Map<string, string>();
  for (const t of raw) {
    if (t.track_id == null) continue;
    if (t.track_name) nameFromData.set(String(t.track_id), t.track_name);
    if (t.track_color) colorFromData.set(String(t.track_id), t.track_color);
  }
  const kindOf = new Map<string, TalkKind>();
  for (const t of talks) if (!kindOf.has(t.trackKey)) kindOf.set(t.trackKey, t.kind);

  let fallback = 0;
  const tracks = [...kindOf].map(([key, kind]): TrackInfo => {
    const name = config.tracks[key]?.name ?? nameFromData.get(key) ?? (key === "other" ? "Other" : `Track ${key}`);
    const color =
      config.tracks[key]?.color ??
      colorFromData.get(key) ??
      (key === SOS_TRACK.key ? SOS_COLOR : kind === "assembly" ? assemblyColor(key) : FALLBACK_COLORS[fallback++ % FALLBACK_COLORS.length]);
    return { key, name, color, kind };
  });
  return tracks.sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.name.localeCompare(b.name));
}

/** Column key -> header for the schedule grid. */
export function roomColumns(talks: Talk[]): Map<string, string> {
  return new Map(talks.filter((t) => t.roomKey).map((t) => [t.roomKey!, t.roomName ?? t.roomKey!]));
}

export function isScheduled(talks: Talk[]): boolean {
  return talks.some((t) => t.start !== null);
}

export function conferenceDays(talks: Talk[]): string[] {
  return [...new Set(talks.map((t) => t.day).filter((d): d is string => d !== null))].sort();
}

const dayFormat = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

export function formatDay(day: string): string {
  return dayFormat.format(new Date(`${day}T12:00:00Z`));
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
