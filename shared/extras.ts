/**
 * Events beyond the curated Fahrplan: assembly events and self-organized sessions (SOS).
 * halfnarp only knows the curated talks, so these come from the hub's public exports:
 *  - schedule.json (Frab format): curated talks plus events on assembly stages, with speakers and language.
 *  - the iCal feed of all events: everything, including SOS and assembly events, but without speakers and
 *    without the assembly. "official" in CATEGORIES marks self-organized sessions; the rest are assembly
 *    events, whose assembly is only on the event's hub page.
 * Everything is turned into halfnarp-shaped talks with `kind`, so the rest of the app treats them alike.
 * Pure functions; the fetching lives in worker/extras.ts.
 */
import { htmlToText } from "./ics";
import type { HalfnarpTalk } from "./types";

/** Track key and name of the self-organized sessions. */
export const SOS_TRACK = { key: "sos", name: "Self-organized sessions" } as const;
/** Schedule columns for events without a stage: one for all assembly events, one for all SOS. */
export const ASSEMBLY_COLUMN = { key: "col:assembly", name: "Assemblies" } as const;
export const SOS_COLUMN = { key: "col:sos", name: "Self-organized" } as const;
/** Assembly slug of the curated stages in schedule.json, and of the hub's pseudo assembly for SOS. */
const CURATED_ASSEMBLY = "ccc";
const SOS_ASSEMBLY = "sos";

export const assemblyTrackKey = (slug: string) => `asm:${slug}`;

export function slugify(name: string): string {
  return (
    name
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "unknown"
  );
}

// ---------------------------------------------------------------- schedule.json

interface FrabPerson {
  public_name?: string | null;
  name?: string | null;
}

interface FrabEvent {
  guid: string;
  code?: string | null;
  date: string;
  /** "HH:MM" */
  duration?: string | null;
  room?: string | null;
  title: string;
  subtitle?: string | null;
  language?: string | null;
  abstract?: string | null;
  description?: string | null;
  persons?: FrabPerson[] | null;
  url?: string | null;
}

export interface FrabSchedule {
  schedule: {
    conference: {
      rooms?: { name: string; assembly?: { name?: string | null; slug?: string | null } | null }[];
      days: { rooms: Record<string, FrabEvent[]> }[];
    };
  };
}

/** "01:30" -> 5400 seconds. */
function frabDuration(value: string | null | undefined): number | null {
  const m = value?.match(/^(\d+):(\d{2})(?::(\d{2}))?$/);
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3] ?? 0) : null;
}

/** "en, de" -> "en" (the app filters by one language per talk). */
const firstLanguage = (value: string | null | undefined) => (value ?? "").split(/[,\s]+/).filter(Boolean)[0] ?? "";

/**
 * Events on assembly stages from schedule.json. Talks on the curated stages, and any talk halfnarp already
 * has (by its pretalx code), are left out. Returns the talks plus every guid in the file, so the iCal
 * step can skip what was handled here.
 */
export function extrasFromSchedule(data: FrabSchedule, curatedIds: Set<string>): { talks: HalfnarpTalk[]; guids: Set<string> } {
  const conf = data?.schedule?.conference;
  const guids = new Set<string>();
  const talks: HalfnarpTalk[] = [];
  if (!conf?.days) return { talks, guids };
  const assemblyOfRoom = new Map((conf.rooms ?? []).map((r) => [r.name, r.assembly ?? null]));

  for (const day of conf.days) {
    for (const [room, events] of Object.entries(day.rooms ?? {})) {
      const assembly = assemblyOfRoom.get(room);
      for (const e of events) {
        if (!e?.guid) continue;
        guids.add(e.guid);
        if ((e.code && curatedIds.has(e.code)) || curatedIds.has(e.guid)) continue;
        const slug = assembly?.slug || (assembly?.name ? slugify(assembly.name) : null);
        if (slug === CURATED_ASSEMBLY) continue;
        const sos = slug === SOS_ASSEMBLY;
        talks.push({
          event_id: e.guid,
          title: e.subtitle ? `${e.title}: ${e.subtitle}` : e.title,
          speaker_names: (e.persons ?? []).map((p) => p.public_name || p.name).filter(Boolean).join(", "),
          abstract: e.abstract || e.description || "",
          language: firstLanguage(e.language),
          kind: sos ? "sos" : "assembly",
          track_id: sos ? SOS_TRACK.key : assemblyTrackKey(slug ?? slugify(room)),
          track_name: sos ? SOS_TRACK.name : (assembly?.name ?? room),
          room_id: `room:${room}`,
          room_name: room,
          location: room,
          start_time: e.date,
          duration: frabDuration(e.duration),
          url: e.url ?? null,
        });
      }
    }
  }
  return { talks, guids };
}

// ---------------------------------------------------------------- iCal

export interface IcalEvent {
  uid: string;
  summary: string;
  start: Date | null;
  end: Date | null;
  categories: string[];
  description: string;
  location: string;
  url: string;
}

const unescapeText = (v: string) => v.replace(/\\n/gi, "\n").replace(/\\([,;\\])/g, "$1");

/** Values like 20261227T103500Z (UTC) or 20261227T113500 (taken as UTC too; the hub always sends Z). */
function icalDate(value: string | undefined): Date | null {
  const m = value?.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?)?Z?$/);
  if (!m) return null;
  const date = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0)));
  return Number.isNaN(date.getTime()) ? null : date;
}

/** The VEVENTs of an iCalendar file (just the fields we use). */
export function parseIcal(text: string): IcalEvent[] {
  const lines = text.replace(/\r\n/g, "\n").replace(/\n[ \t]/g, "").split("\n");
  const events: IcalEvent[] = [];
  let cur: Record<string, string> | null = null;
  for (const line of lines) {
    if (line === "BEGIN:VEVENT") cur = {};
    else if (line === "END:VEVENT") {
      if (cur?.UID) {
        events.push({
          uid: cur.UID,
          summary: unescapeText(cur.SUMMARY ?? ""),
          start: icalDate(cur.DTSTART),
          end: icalDate(cur.DTEND),
          categories: (cur.CATEGORIES ?? "")
            .split(/(?<!\\),/)
            .map((c) => unescapeText(c).trim())
            .filter(Boolean),
          description: unescapeText(cur.DESCRIPTION ?? ""),
          location: unescapeText(cur.LOCATION ?? "").trim(),
          url: unescapeText(cur.URL ?? "").trim(),
        });
      }
      cur = null;
    } else if (cur) {
      const colon = line.indexOf(":");
      if (colon > 0) cur[line.slice(0, colon).split(";")[0].toUpperCase()] = line.slice(colon + 1);
    }
  }
  return events;
}

/** The hub puts "Full details: <url>" and a "Description:" label in front of the text. */
function icalAbstract(description: string): string {
  return description
    .replace(/^Full details:\s*\S+\s*/i, "")
    .replace(/^Description:\s*/i, "")
    .trim();
}

/** Hub "official" category = self-organized session (assembly events have none). */
export const isSosEvent = (e: IcalEvent) => e.categories.some((c) => c.toLowerCase() === "official");

export interface Assembly {
  slug: string;
  name: string;
}

/**
 * The iCal events that neither halfnarp nor schedule.json cover. `assemblyOf` maps a hub event URL to its
 * assembly (from the event page); without it the location stands in for the assembly name.
 */
export function extrasFromIcal(events: IcalEvent[], known: Set<string>, assemblyOf: Map<string, Assembly>): HalfnarpTalk[] {
  const talks: HalfnarpTalk[] = [];
  for (const e of events) {
    if (known.has(e.uid) || !e.start || !e.end) continue;
    const assembly = assemblyOf.get(e.url);
    const sos = assembly ? assembly.slug === SOS_ASSEMBLY : isSosEvent(e);
    const fallbackName = e.location || "Other assemblies";
    const track = sos
      ? SOS_TRACK
      : { key: assemblyTrackKey(assembly?.slug ?? slugify(fallbackName)), name: assembly?.name ?? fallbackName };
    const column = sos ? SOS_COLUMN : ASSEMBLY_COLUMN;
    talks.push({
      event_id: e.uid,
      title: e.summary,
      speaker_names: "",
      abstract: icalAbstract(e.description),
      language: "",
      kind: sos ? "sos" : "assembly",
      track_id: track.key,
      track_name: track.name,
      room_id: column.key,
      room_name: column.name,
      location: e.location || null,
      start_time: e.start.toISOString(),
      duration: Math.round((e.end.getTime() - e.start.getTime()) / 1000),
      url: e.url || null,
    });
  }
  return talks;
}

/** Events that need their hub page fetched to learn the assembly: the non-SOS ones not covered otherwise. */
export function needsAssemblyLookup(events: IcalEvent[], known: Set<string>): IcalEvent[] {
  return events.filter((e) => !known.has(e.uid) && !isSosEvent(e) && e.url);
}

/** The organising assembly from a hub event page (its first /assembly/<slug>/ link). */
export function assemblyFromEventPage(html: string): Assembly | null {
  const m = html.match(/href="[^"]*\/assembly\/([^/"]+)\/"[^>]*>([^<]+)</);
  if (!m) return null;
  const name = htmlToText(m[2]);
  return name ? { slug: m[1], name } : null;
}
