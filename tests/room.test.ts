import { describe, expect, test } from "bun:test";
import { roomOf, roomLabel } from "../shared/room";
import { toApiTalks } from "../shared/api-schedule";
import { eventsFromHalfnarp } from "../shared/ics";
import { normalizeTalks, roomColumns } from "../src/lib/talks";
import type { AppConfig, HalfnarpTalk } from "../shared/types";

// Shape halfnarp sends today for about half the talks.
const access = {
  id: 29,
  name: { en: "access" },
  description: { de: "Halle A4", en: "Hall A4" },
  uuid: "1f2ddfbc-0000-0000-0000-000000000000",
  guid: null,
  capacity: 2992,
  position: 0,
};

describe("roomOf", () => {
  test("number form", () => {
    expect(roomOf({ room_id: 29 })).toEqual({ key: "29", name: null });
  });
  test("string id", () => {
    expect(roomOf({ room_id: "room:Späti", room_name: "Späti" })).toEqual({ key: "room:Späti", name: null });
  });
  test("object form", () => {
    expect(roomOf({ room_id: access })).toEqual({ key: "29", name: "access" });
  });
  test("object with name.de only", () => {
    expect(roomOf({ room_id: { id: 30, name: { de: "Gabel" } } })).toEqual({ key: "30", name: "Gabel" });
  });
  test("object with other language only, or a plain string name", () => {
    expect(roomOf({ room_id: { id: 31, name: { fr: "inspecter" } } }).name).toBe("inspecter");
    expect(roomOf({ room_id: { id: 37, name: "distribute" } }).name).toBe("distribute");
  });
  test("null, missing and room_unknown", () => {
    expect(roomOf({ room_id: null })).toEqual({ key: null, name: null });
    expect(roomOf({})).toEqual({ key: null, name: null });
    expect(roomOf({ room_id: "room_unknown" })).toEqual({ key: null, name: null });
    expect(roomOf({ room_id: { name: { en: "nowhere" } } })).toEqual({ key: null, name: null });
  });
  test("label: config, then object name, then room_name, then key", () => {
    expect(roomLabel({ room_id: access }, { "29": "Saal access" })).toBe("Saal access");
    expect(roomLabel({ room_id: access, room_name: "x" }, {})).toBe("access");
    expect(roomLabel({ room_id: 29, room_name: "x" }, {})).toBe("x");
    expect(roomLabel({ room_id: 29 }, {})).toBe("29");
    expect(roomLabel({ room_id: "room_unknown" }, {})).toBeNull();
  });
});

const config: AppConfig = { eventName: "40C3", tracks: {}, rooms: { "28": "modify", "29": "access" }, timezone: "Europe/Berlin" };
const raw: HalfnarpTalk[] = [
  { event_id: 1, title: "Opening Ceremony", room_id: access, start_time: "2026-12-27T09:30:00Z", duration: 1800 },
  { event_id: 2, title: "Number form", room_id: 29, start_time: "2026-12-27T11:00:00Z", duration: 1800 },
  { event_id: 3, title: "de only", room_id: { id: 30, name: { de: "Gabel" } }, start_time: "2026-12-27T11:00:00Z", duration: 1800 },
  { event_id: 4, title: "Null", room_id: null },
  { event_id: 5, title: "Unknown", room_id: "room_unknown" },
];

describe("talk mapping", () => {
  test("object and number form land in the same column", () => {
    const talks = normalizeTalks(raw, config);
    expect(talks.map((t) => [t.roomKey, t.roomName])).toEqual([
      ["29", "access"],
      ["29", "access"],
      ["30", "Gabel"],
      [null, null],
      [null, null],
    ]);
    const cols = roomColumns(talks);
    expect([...cols]).toEqual([
      ["29", "access"],
      ["30", "Gabel"],
    ]);
    expect([...cols.values()]).not.toContain("[object Object]");
  });

  test("API and calendar show the room name", () => {
    const api = toApiTalks(raw, config);
    expect(api.map((t) => t.talk.room)).toEqual(["access", "access", "Gabel", null, null]);
    const events = eventsFromHalfnarp(raw, new Set(["1", "3"]), config.rooms);
    expect(events.map((e) => e.location)).toEqual(["access", "Gabel"]);
  });
});
