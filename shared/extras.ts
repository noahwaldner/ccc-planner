/**
 * Events beyond the curated Fahrplan: assembly events, self-organized sessions (SOS) and lightning talks.
 * halfnarp only knows the curated talks, so these come from the hub:
 *  - schedule.json (Frab format, public): curated talks plus events on assembly stages. Also the only place
 *    that links a hub event (guid) to its halfnarp id (pretalx code), so curated talks aren't listed twice.
 *  - the hub API (/events/, needs an API token): every event with its kind, assembly, room and track.
 * Everything is turned into halfnarp-shaped talks with `kind`, so the rest of the app treats them alike.
 * Pure functions; the fetching lives in worker/extras.ts.
 */
import type { HalfnarpTalk } from "./types";

/** Track key and name of the self-organized sessions. */
export const SOS_TRACK = { key: "sos", name: "Self-organized sessions" } as const;
/** Schedule columns for events without a stage: one for all assembly events, one for all SOS. */
export const ASSEMBLY_COLUMN = { key: "col:assembly", name: "Assemblies" } as const;
export const SOS_COLUMN = { key: "col:sos", name: "Self-organized" } as const;
export const LIGHTNING_TRACK = { key: "lightning", name: "Lightning talks" } as const;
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
  slug?: string | null;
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
 * has (by its pretalx code), are left out. Returns the talks plus every guid and slug in the file, so the
 * hub step can skip what was handled here.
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
        // The hub uses the same slug, a second way to recognise these events in the hub API.
        if (e.slug) guids.add(e.slug);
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

// ---------------------------------------------------------------- hub API

/** What we read of the hub API's EventAttributes (GET /events/). */
export interface HubEvent {
  id: string;
  slug?: string;
  /** official, assembly, sos, lightning, internal, blocker */
  kind?: string | null;
  name: string;
  location?: string | null;
  abstract?: string | null;
  description?: { preferred?: string; en?: string; de?: string } | null;
  schedule_start?: string | null;
  schedule_end?: string | null;
  short_url?: string | null;
  track_id?: number | null;
  assembly_id?: string | null;
  room_id?: string | null;
  speakers?: { display_name?: string }[] | null;
  languages?: { iso_639_1?: string | null; tag?: string | null }[] | null;
  language?: string | null;
}

export interface HubLookup {
  assemblies: Map<string, { slug: string; name: string }>;
  rooms: Map<string, string>;
  tracks: Map<number, { name: string; color?: string | null }>;
}

/** Hub kinds we list, and what they count as here. Internal events and blockers are left out. */
function kindOf(hubKind: string | null | undefined): "curated" | "assembly" | "sos" | null {
  switch (hubKind ?? "assembly") {
    case "official":
    case "lightning":
      return "curated";
    case "assembly":
      return "assembly";
    case "sos":
      return "sos";
    default:
      return null;
  }
}

const listed = (e: HubEvent, skip: Set<string>) => !skip.has(e.id) && !(e.slug && skip.has(e.slug)) && kindOf(e.kind) !== null && !!e.schedule_start;

/** Assemblies, rooms and tracks the listed events refer to, to look up their names. */
export function hubReferences(events: HubEvent[], skip: Set<string>) {
  const assemblies = new Set<string>();
  const rooms = new Set<string>();
  const tracks = new Set<number>();
  for (const e of events) {
    if (!listed(e, skip)) continue;
    if (e.assembly_id && kindOf(e.kind) === "assembly") assemblies.add(e.assembly_id);
    if (e.room_id) rooms.add(e.room_id);
    if (e.track_id != null) tracks.add(e.track_id);
  }
  return { assemblies: [...assemblies], rooms: [...rooms], tracks: [...tracks] };
}

/**
 * Hub events as talks, except the ones in `skip` (already listed from halfnarp or schedule.json).
 * Each assembly is its own track; all SOS share one. Official events that halfnarp lacks keep their hub track.
 */
export function extrasFromHub(events: HubEvent[], skip: Set<string>, lookup: HubLookup): HalfnarpTalk[] {
  const talks: HalfnarpTalk[] = [];
  for (const e of events) {
    if (!listed(e, skip)) continue;
    const kind = kindOf(e.kind)!;
    const start = new Date(e.schedule_start!);
    const end = e.schedule_end ? new Date(e.schedule_end) : null;
    if (Number.isNaN(start.getTime())) continue;
    const room = e.room_id ? lookup.rooms.get(e.room_id) : undefined;

    let track: { key: string; name: string; color?: string | null };
    if (kind === "sos") track = SOS_TRACK;
    else if (kind === "assembly") {
      const a = e.assembly_id ? lookup.assemblies.get(e.assembly_id) : undefined;
      const name = a?.name ?? room ?? e.location ?? "Other assemblies";
      track = { key: assemblyTrackKey(a?.slug ?? slugify(name)), name };
    } else if (e.kind === "lightning") track = LIGHTNING_TRACK;
    else {
      const t = e.track_id != null ? lookup.tracks.get(e.track_id) : undefined;
      track = { key: `hub:${e.track_id ?? "none"}`, name: t?.name ?? "Other", color: t?.color };
    }
    // Stage-less kinds share a column; curated events get their room's column.
    const column = kind === "sos" ? SOS_COLUMN : kind === "assembly" ? ASSEMBLY_COLUMN : room ? { key: `room:${room}`, name: room } : null;
    const lang = e.languages?.[0];

    talks.push({
      event_id: e.id,
      title: e.name,
      speaker_names: (e.speakers ?? []).map((p) => p.display_name).filter(Boolean).join(", "),
      abstract: e.abstract || e.description?.en || e.description?.preferred || e.description?.de || "",
      language: (lang?.iso_639_1 ?? lang?.tag ?? firstLanguage(e.language)).toLowerCase(),
      kind,
      track_id: track.key,
      track_name: track.name,
      track_color: track.color ?? null,
      room_id: column?.key ?? null,
      room_name: column?.name ?? null,
      location: room ?? e.location ?? null,
      start_time: start.toISOString(),
      duration: end && !Number.isNaN(end.getTime()) ? Math.round((end.getTime() - start.getTime()) / 1000) : null,
      url: e.short_url ?? null,
    });
  }
  return talks;
}
