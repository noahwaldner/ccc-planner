/**
 * Wire format of the original halfnarp API (https://github.com/tomster/halfnarp).
 * Talks are served by GET /-/talkpreferences as a plain array.
 */
export type TalkId = string | number;

/**
 * Where an event comes from: the curated Fahrplan (halfnarp), an assembly, or a self-organized session.
 * Only the curated talks are in halfnarp; the others are merged in from the hub (see shared/extras.ts).
 * Lightning talks and official events missing from halfnarp count as curated.
 */
export type TalkKind = "curated" | "assembly" | "sos";

/** Room object halfnarp sends in `room_id` for some talks. Only `id` and `name` are used. */
export interface HalfnarpRoom {
  id?: number | string | null;
  /** Localised ({ en, de, ... }) or plain. */
  name?: Record<string, string | null | undefined> | string | null;
  description?: Record<string, string | null | undefined> | string | null;
  [extra: string]: unknown;
}

export interface HalfnarpTalk {
  event_id: TalkId;
  title: string;
  speaker_names?: string | null;
  abstract?: string | null;
  language?: string | null;
  track_id?: number | string | null;
  track_name?: string | null;
  /** Color of tracks config/event.json doesn't know (from the hub). */
  track_color?: string | null;
  /** A plain id, or (for some talks) the full room object. Read it with roomOf() from shared/room.ts. */
  room_id?: number | string | HalfnarpRoom | null;
  room_name?: string | null;
  /** ISO 8601. "1970-01-01" (or missing) means "not scheduled yet". */
  start_time?: string | null;
  /** Seconds. */
  duration?: number | null;
  /** Missing means "curated" (plain halfnarp data). */
  kind?: TalkKind;
  /** Where an assembly or self-organized event happens, as its organisers wrote it (room_* is the schedule column). */
  location?: string | null;
  /** Event page on the hub. */
  url?: string | null;
}

/** GET /api/me: the logged-in member. */
export interface Me {
  id: string;
  name: string;
  /** Their own login code (XXXX-XXXX-XXXX-XXXX), to open the app on another device. */
  login_code: string;
  /** Public share id for /share/<hash> (sha256 of the login key, like halfnarp's hashed_uid). */
  share_hash: string;
  /** hashed_uid on the official halfnarp, once they've created that link; null before. */
  halfnarp_hash: string | null;
  /** Whether my picks appear in the Team view (for everyone, me included). */
  share_with_team: boolean;
  /** What the admin has enabled for members. */
  settings: AppSettings;
  talk_ids: TalkId[];
  /** Among the picks, the ones I starred as must-see (helps decide when picks overlap). Subset of talk_ids. */
  favourite_ids: TalkId[];
  updated_at: string;
  /** Their view settings; missing keys mean "use the default". */
  preferences: Preferences;
  /** Set by the admin: the app is covered by a popup that only the admin can remove. */
  paywall: boolean;
}

/**
 * Favourites are a subset of the picks: only picked talks can be starred, and duplicates are dropped.
 * Returned in the order of `picks`, so what gets stored is deterministic.
 */
export function favouriteSubset(picks: TalkId[], favourites: TalkId[]): TalkId[] {
  const starred = new Set(favourites.map(String));
  return picks.filter((id) => starred.has(String(id)));
}

/** View settings a member can flip; stored per member so they follow them across devices. */
/** showAllEvents: also show assembly events and self-organized sessions, not just the curated talks. */
export const PREFERENCE_KEYS = ["showUnselected", "teamShowFreeTime", "teamShowOverlaps", "showAllEvents"] as const;
export type PreferenceKey = (typeof PREFERENCE_KEYS)[number];
export type Preferences = Partial<Record<PreferenceKey, boolean>>;

/** Keeps only known keys with boolean values (input from the client or the database). */
export function cleanPreferences(value: unknown): Preferences {
  const out: Preferences = {};
  if (!value || typeof value !== "object") return out;
  for (const key of PREFERENCE_KEYS) {
    const v = (value as Record<string, unknown>)[key];
    if (typeof v === "boolean") out[key] = v;
  }
  return out;
}

/** GET /api/share/{hash}: someone's picks, readable without logging in. */
export interface SharedSelection {
  name: string;
  talk_ids: TalkId[];
}

/** Display metadata the halfnarp JSON does not carry (track/room names). */
export interface AppConfig {
  eventName: string;
  tracks: Record<string, { name: string; color?: string }>;
  rooms: Record<string, string>;
  /** IANA zone the conference happens in, used to bucket talks into days. */
  timezone: string;
}

/** Admin -> Settings. Sent to members with /api/me (not public). */
export interface AppSettings {
  /** Members see "Share my picks with the team" in the Sharing dialog (and may change it). */
  teamVisibilityToggle: boolean;
  /** Members see "Open in official halfnarp" (sends their picks to halfnarp on request). */
  halfnarpLink: boolean;
}

/** One person in GET /api/team (everyone on the site with at least one pick). */
export interface TeamPerson {
  /** hashed_uid, stable and safe to show. */
  id: string;
  name: string;
  talk_ids: TalkId[];
  /** True for the person identified by the `X-Halfnarp-Uid` header. */
  is_me: boolean;
}

// ---------------------------------------------------------------- access control

/** GET /api/session */
export interface SessionResponse {
  /** Logged in with a login code. */
  member: boolean;
  /** Has a valid admin cookie (may or may not also be a member). */
  admin: boolean;
  /** Name of the logged-in member (to confirm before switching accounts via a login link). */
  name: string | null;
}

export interface AdminMember {
  id: string;
  name: string;
  login_code: string;
  picks: number;
  revoked_at: string | null;
  /** False if the member hid their picks from the Team view. */
  share_with_team: boolean;
  /** Admin-only: the member sees the paywall popup until this is switched off. */
  paywall: boolean;
  last_login_at: string | null;
  created_at: string;
  updated_at: string;
}

/** GET /api/admin/stats */
export interface AdminStats {
  kpis: { members: number; loggedIn: number; withPicks: number; picks: number };
  /** One point per day (conference timezone) from the first recorded event until today. */
  timeline: { date: string; picks: number; membersWithPicks: number }[];
  /** Current picks per member, most first. */
  perMember: { name: string; picks: number; hidden: boolean; blocked: boolean }[];
}

export interface AdminOverview {
  counts: { members: number; active: number; votes: number };
  /** Votes per talk id, most wanted first. */
  topTalks: { talk_id: string; votes: number }[];
}

// ---------------------------------------------------------------- public API (/api/v1)

/** A talk as the public API returns it. Times are null until the Fahrplan is published. */
export interface ApiTalk {
  id: TalkId;
  title: string;
  speakers: string;
  /** Plain text. Left out with ?brief=1. */
  abstract?: string;
  language: string;
  track: string | null;
  room: string | null;
  /** Conference day "YYYY-MM-DD" (talks after midnight count to the day before). */
  day: string | null;
  /** ISO 8601 (UTC). */
  start: string | null;
  end: string | null;
  /** "HH:MM" in the conference timezone. */
  start_local: string | null;
  end_local: string | null;
  duration_min: number;
  /** "curated" (Fahrplan), "assembly" (an assembly's own event) or "sos" (self-organized session). */
  kind: TalkKind;
  /** Only when called with a login code: whether it's in my picks. */
  picked?: boolean;
}

export interface ApiConflict {
  day: string;
  /** The span where two or more picks run at once. */
  start: string;
  end: string;
  start_local: string;
  end_local: string;
  overlap_min: number;
  /** Picks that run during this span, with the teammates who also picked each one. */
  talks: (ApiTalk & { team: string[] })[];
}

export interface ApiFreeSlot {
  day: string;
  start: string;
  end: string;
  start_local: string;
  end_local: string;
  free_min: number;
  /** Talks I haven't picked that fit completely into this slot. */
  fits: ApiTalk[];
}
