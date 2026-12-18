import type { HalfnarpTalk } from "./types";

/** One calendar entry. Shared by the browser download and the live feed (/api/calendar/<id>.ics). */
export interface IcsEvent {
  key: string;
  title: string;
  description: string;
  location: string | null;
  start: Date;
  end: Date;
}

/** halfnarp start_time; it uses 1970-01-01 (or nothing) for "not scheduled yet". */
export function parseStart(value: string | null | undefined): Date | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime()) || date.getUTCFullYear() < 2000) return null;
  return date;
}

/** halfnarp duration (seconds) in minutes; one hour when missing. */
export function durationMinutes(seconds: number | null | undefined): number {
  return Math.max(5, Math.round((seconds ?? 3600) / 60));
}

const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");

/** RFC 5545 text escaping. */
function escape(text: string): string {
  return text.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

/** RFC 5545 line folding. */
function fold(line: string): string {
  const out: string[] = [];
  let rest = line;
  while (rest.length > 74) {
    out.push(rest.slice(0, 74));
    rest = ` ${rest.slice(74)}`;
  }
  out.push(rest);
  return out.join("\r\n");
}

export interface CalendarOptions {
  name: string;
  /** Makes UIDs unique per member; the same value in download and feed avoids duplicates. */
  uidPrefix: string;
  /** Event id from config/event.json; keeps UIDs apart between years. */
  eventId: string;
  /** For subscribed feeds: how often clients should re-fetch (clients may poll less often). */
  refreshMinutes?: number;
}

export function buildCalendar(events: IcsEvent[], { name, uidPrefix, eventId, refreshMinutes }: CalendarOptions): string {
  const uidSuffix = `ccc-planner-${eventId.replace(/[^\w.-]/g, "_")}`;
  const now = stamp(new Date());
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//CCC Planner//EN", `X-WR-CALNAME:${escape(name)}`];
  if (refreshMinutes) lines.push(`REFRESH-INTERVAL;VALUE=DURATION:PT${refreshMinutes}M`, `X-PUBLISHED-TTL:PT${refreshMinutes}M`);
  for (const e of events) {
    lines.push(
      "BEGIN:VEVENT",
      `UID:${uidPrefix}-${e.key}@${uidSuffix}`,
      `DTSTAMP:${now}`,
      `DTSTART:${stamp(e.start)}`,
      `DTEND:${stamp(e.end)}`,
      `SUMMARY:${escape(e.title)}`,
      `DESCRIPTION:${escape(e.description)}`,
      ...(e.location ? [`LOCATION:${escape(e.location)}`] : []),
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** Plain text from halfnarp's HTML abstracts, without a DOM (the Worker has none). */
export function htmlToText(html: string): string {
  return html
    .replace(/<(br|\/p|\/div|\/li)\b[^>]*>/gi, " ")
    .replace(/<[^>]*>/g, "")
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, ref: string) => {
      if (ref[0] !== "#") return ENTITIES[ref.toLowerCase()] ?? m;
      const code = ref[1] === "x" || ref[1] === "X" ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
    })
    .replace(/\s+/g, " ")
    .trim();
}

/** Calendar entries for the picked talks that have a slot, straight from the halfnarp JSON. */
export function eventsFromHalfnarp(raw: HalfnarpTalk[], picked: Set<string>, rooms: Record<string, string>): IcsEvent[] {
  const events: IcsEvent[] = [];
  for (const t of raw) {
    if (!picked.has(String(t.event_id))) continue;
    const start = parseStart(t.start_time);
    if (!start) continue;
    const roomKey = t.room_id == null || t.room_id === "room_unknown" ? null : String(t.room_id);
    events.push({
      key: String(t.event_id),
      title: t.title,
      description: [t.speaker_names ?? "", htmlToText(t.abstract ?? ""), t.url ?? ""].filter(Boolean).join("\n\n"),
      location: t.location ?? (roomKey ? (rooms[roomKey] ?? t.room_name ?? roomKey) : null),
      start,
      end: new Date(start.getTime() + durationMinutes(t.duration) * 60_000),
    });
  }
  return events.sort((a, b) => a.start.getTime() - b.start.getTime());
}
