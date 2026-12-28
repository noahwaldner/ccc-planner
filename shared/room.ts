/**
 * halfnarp's `room_id` is mixed-type: a plain id (number or string) for some talks, a full room object
 * (`{ id, name: { en, de }, ... }`) for others. Everything that reads a talk's room goes through here,
 * so both forms of the same room end up with the same key ("29").
 */
import type { HalfnarpRoom, HalfnarpTalk } from "./types";

export interface RoomRef {
  /** Schedule column / config.rooms key; null when the talk has no room yet. */
  key: string | null;
  /** Name carried by the room object, if any. */
  name: string | null;
}

const NO_ROOM: RoomRef = { key: null, name: null };

function nameOf(name: HalfnarpRoom["name"]): string | null {
  if (typeof name === "string") return name || null;
  if (!name || typeof name !== "object") return null;
  const first = name.en || name.de || Object.values(name).find((v) => typeof v === "string" && v);
  return typeof first === "string" && first ? first : null;
}

export function roomOf(t: Pick<HalfnarpTalk, "room_id">): RoomRef {
  const r = t.room_id;
  if (r == null || r === "room_unknown") return NO_ROOM;
  if (typeof r === "object") {
    if (r.id == null || r.id === "") return NO_ROOM;
    return { key: String(r.id), name: nameOf(r.name) };
  }
  return { key: String(r), name: null };
}

/** Display name: config.rooms, then the room object's name, then room_name, then the key itself. */
export function roomLabel(t: Pick<HalfnarpTalk, "room_id" | "room_name">, rooms: Record<string, string>): string | null {
  const { key, name } = roomOf(t);
  if (!key) return null;
  return rooms[key] ?? name ?? t.room_name ?? key;
}
