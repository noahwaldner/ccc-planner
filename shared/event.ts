import type { AppConfig } from "./types";

/** config/event.json: everything that changes from one congress to the next. */
export interface EventConfig {
  /** Separates the data of different years; changing it starts with an empty member list. */
  eventId: string;
  eventName: string;
  /** IANA zone the conference happens in. */
  timezone: string;
  /** halfnarp endpoint the talk list is pulled from. */
  halfnarpUpstream: string;
  /**
   * Optional: the hub's schedule.json. Adds the events on assembly stages, and is needed for hubApi.
   */
  scheduleUpstream?: string;
  /**
   * Optional: base URL of the hub API. With the HUB_API_TOKEN secret it adds all assembly events, self-organized
   * sessions and lightning talks. Members switch between curated talks and all events.
   */
  hubApi?: string;
  /** Also send every member's picks to the official halfnarp, so they count for the real Fahrplan. */
  forwardVotes: boolean;
  /** halfnarp track_id -> name and color. Unknown ids show as "Track <id>". */
  tracks: AppConfig["tracks"];
  /** halfnarp room_id -> Fahrplan room name. */
  rooms: AppConfig["rooms"];
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isText = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";

/** Checks a parsed event.json. Throws an error that names the first bad field. */
export function parseEvent(value: unknown): EventConfig {
  if (!isObject(value)) throw new Error("must be a JSON object");
  for (const key of ["eventId", "eventName", "timezone", "halfnarpUpstream"]) {
    if (!isText(value[key])) throw new Error(`"${key}" must be a non-empty string`);
  }
  try {
    new Intl.DateTimeFormat("en", { timeZone: value.timezone as string });
  } catch {
    throw new Error(`"timezone" must be a time zone like "Europe/Berlin"`);
  }
  if (!/^https?:\/\//.test(value.halfnarpUpstream as string) || !URL.canParse(value.halfnarpUpstream as string)) {
    throw new Error(`"halfnarpUpstream" must be an http(s) URL`);
  }
  for (const key of ["scheduleUpstream", "hubApi"]) {
    const v = value[key];
    if (v !== undefined && (typeof v !== "string" || !/^https?:\/\//.test(v) || !URL.canParse(v))) {
      throw new Error(`"${key}" must be an http(s) URL (or left out)`);
    }
  }
  if (typeof value.forwardVotes !== "boolean") throw new Error(`"forwardVotes" must be true or false`);
  if (!isObject(value.tracks)) throw new Error(`"tracks" must be an object`);
  for (const [id, track] of Object.entries(value.tracks)) {
    if (!isObject(track) || !isText(track.name)) throw new Error(`"tracks.${id}.name" must be a non-empty string`);
    if (track.color !== undefined && !isText(track.color)) throw new Error(`"tracks.${id}.color" must be a color like "#a855f7"`);
  }
  if (!isObject(value.rooms)) throw new Error(`"rooms" must be an object`);
  for (const [id, room] of Object.entries(value.rooms)) {
    if (!isText(room)) throw new Error(`"rooms.${id}" must be a non-empty string`);
  }
  return value as unknown as EventConfig;
}
