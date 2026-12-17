import { describe, expect, test } from "bun:test";
import { filterTalks, findConflicts, findFreeSlots, toApiTalks } from "../shared/api-schedule";
import type { HalfnarpTalk, TeamPerson } from "../shared/types";

const ctx = { timezone: "Europe/Berlin", tracks: { "53": { name: "Security" } }, rooms: { "28": "modify" } };

/** Talk on 27 Dec 2026 starting at local HH:MM (Berlin is UTC+1 in December). */
const talk = (id: number, hhmm: string, min: number, extra: Partial<HalfnarpTalk> = {}): HalfnarpTalk => {
  const [h, m] = hhmm.split(":").map(Number);
  const utc = new Date(Date.UTC(2026, 11, 27, h - 1, m));
  return { event_id: id, title: `Talk ${id}`, start_time: utc.toISOString(), duration: min * 60, ...extra };
};

describe("toApiTalks", () => {
  test("local times, day, track and room names", () => {
    const [t] = toApiTalks([talk(1, "11:00", 40, { track_id: 53, room_id: 28, abstract: "<p>Hi &amp; bye</p>" })], ctx);
    expect(t.talk).toMatchObject({
      day: "2026-12-27",
      start_local: "11:00",
      end_local: "11:40",
      duration_min: 40,
      track: "Security",
      room: "modify",
      abstract: "Hi & bye",
    });
    expect(t.talk.picked).toBeUndefined();
  });

  test("after-midnight talks count to the day before", () => {
    const raw = { ...talk(2, "00:30", 30), start_time: new Date(Date.UTC(2026, 11, 27, 23, 30)).toISOString() };
    expect(toApiTalks([raw], ctx)[0].talk).toMatchObject({ day: "2026-12-27", start_local: "00:30" });
  });

  test("unscheduled talks have no times", () => {
    const [t] = toApiTalks([{ event_id: 3, title: "Later", start_time: "1970-01-01T00:00:00Z" }], ctx);
    expect(t.talk).toMatchObject({ day: null, start: null, start_local: null });
  });
});

test("filterTalks by text, track and picked", () => {
  const all = toApiTalks([talk(1, "11:00", 40, { track_id: 53 }), talk(2, "12:00", 40, { title: "Rockets" })], ctx, new Set(["2"]));
  expect(filterTalks(all, { q: "rocket" }).map((t) => t.key)).toEqual(["2"]);
  expect(filterTalks(all, { track: "secur" }).map((t) => t.key)).toEqual(["1"]);
  expect(filterTalks(all, { picked: false }).map((t) => t.key)).toEqual(["1"]);
});

describe("findConflicts", () => {
  const team: TeamPerson[] = [
    { id: "a", name: "Ada", talk_ids: [2], is_me: false },
    { id: "me", name: "Me", talk_ids: [1, 2], is_me: true },
  ];

  test("overlap span, talks involved and teammates", () => {
    const picks = toApiTalks([talk(1, "11:00", 60), talk(2, "11:30", 60), talk(3, "14:00", 30)], ctx);
    const conflicts = findConflicts(picks, team, ctx.timezone);
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]).toMatchObject({ day: "2026-12-27", start_local: "11:30", end_local: "12:00", overlap_min: 30 });
    expect(conflicts[0].talks.map((t) => [t.id, t.team])).toEqual([
      [1, []],
      [2, ["Ada"]],
    ]);
  });

  test("back-to-back talks don't conflict", () => {
    expect(findConflicts(toApiTalks([talk(1, "11:00", 60), talk(2, "12:00", 60)], ctx), [], ctx.timezone)).toEqual([]);
  });
});

describe("findFreeSlots", () => {
  const all = toApiTalks([talk(1, "11:00", 60), talk(2, "12:30", 30), talk(3, "13:00", 60), talk(4, "15:00", 60)], ctx);

  test("gaps around my picks, with the unpicked talks that fit", () => {
    const slots = findFreeSlots(all, new Set(["1", "4"]), ctx.timezone);
    expect(slots.map((s) => [s.start_local, s.end_local, s.fits.map((t) => t.id)])).toEqual([["12:00", "15:00", [2, 3]]]);
  });

  test("a day without picks is one slot", () => {
    const slots = findFreeSlots(all, new Set(), ctx.timezone);
    expect(slots.map((s) => [s.start_local, s.end_local, s.free_min])).toEqual([["11:00", "16:00", 300]]);
  });

  test("min filters short gaps", () => {
    expect(findFreeSlots(all, new Set(["1", "3", "4"]), ctx.timezone, { minFree: 61 })).toEqual([]);
  });
});
