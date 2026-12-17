import { describe, expect, test } from "bun:test";
import { clashLosers, dayConflicts, findBands, findConflicts, formatDuration } from "../src/lib/bands";
import type { Talk } from "../src/lib/talks";

const iv = (start: number, end: number) => ({ start, end });

describe("findBands", () => {
  test("no talks, no bands", () => {
    expect(findBands([])).toEqual([]);
  });

  test("overlap where two talks run at once", () => {
    expect(findBands([iv(600, 660), iv(630, 700)])).toEqual([{ kind: "overlap", from: 630, to: 660 }]);
  });

  test("touching talks are not an overlap", () => {
    expect(findBands([iv(600, 660), iv(660, 700)])).toEqual([]);
  });

  test("free time between talks, short changeovers ignored", () => {
    expect(findBands([iv(600, 640), iv(650, 690), iv(750, 790)])).toEqual([{ kind: "free", from: 690, to: 750 }]);
  });

  test("merges a three-way overlap into one band", () => {
    expect(findBands([iv(600, 700), iv(620, 680), iv(650, 720)])).toEqual([{ kind: "overlap", from: 620, to: 700 }]);
  });
});

test("formatDuration", () => {
  expect(formatDuration(45)).toBe("45m");
  expect(formatDuration(60)).toBe("1h");
  expect(formatDuration(95)).toBe("1h 35m");
});

/** A scheduled talk on `day` starting at `start` minutes of that day. */
const talk = (id: string, day: string | null, start: number | null, min: number): Talk => ({
  key: id,
  rawId: id,
  title: `Talk ${id}`,
  speakers: "",
  abstract: "",
  language: "en",
  trackKey: "1",
  roomKey: null,
  roomName: null,
  start: null,
  end: null,
  durationMin: min,
  day,
  minuteOfDay: start,
});

describe("findConflicts", () => {
  test("one entry per overlap, with the items involved", () => {
    const conflicts = findConflicts([{ start: 600, end: 660, key: "a" }, { start: 630, end: 700, key: "b" }, { start: 800, end: 830, key: "c" }]);
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0].from).toBe(630);
    expect(conflicts[0].to).toBe(660);
    expect(conflicts[0].items.map((i) => i.key)).toEqual(["a", "b"]);
  });

  test("touching talks are not a conflict, and free time is no conflict", () => {
    expect(findConflicts([iv(600, 660), iv(660, 700), iv(800, 900)])).toEqual([]);
  });

  test("a three-way overlap is one conflict with all three", () => {
    const conflicts = findConflicts([iv(600, 700), iv(620, 680), iv(650, 720)]);
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0].items).toHaveLength(3);
  });
});

describe("dayConflicts", () => {
  const day1 = "2026-12-27";
  const day2 = "2026-12-28";

  test("groups per day, earliest day first, talks earliest first", () => {
    const conflicts = dayConflicts([
      talk("b", day2, 600, 60),
      talk("a", day1, 600, 60),
      talk("late", day1, 630, 30),
      talk("d", day2, 620, 60),
    ]);
    expect(conflicts.map((c) => [c.day, c.from, c.to])).toEqual([
      [day1, 630, 660],
      [day2, 620, 660],
    ]);
    expect(conflicts[0].talks.map((t) => t.key)).toEqual(["a", "late"]);
  });

  test("ignores unscheduled talks and days without overlaps", () => {
    expect(dayConflicts([talk("x", null, null, 30), talk("y", day1, 600, 60), talk("z", day2, 700, 30)])).toEqual([]);
  });
});

describe("clashLosers", () => {
  test("the unstarred talks of a clash with a favourite", () => {
    const conflicts = [
      { day: "2026-12-27", from: 630, to: 660, talks: [talk("a", "2026-12-27", 600, 60), talk("b", "2026-12-27", 630, 60)] },
    ];
    expect([...clashLosers(conflicts, new Set(["a"]))]).toEqual(["b"]);
    expect([...clashLosers(conflicts, new Set(["b"]))]).toEqual(["a"]);
  });

  test("nothing fades while the clash has no favourite", () => {
    const conflicts = [
      { day: "2026-12-27", from: 630, to: 660, talks: [talk("a", "2026-12-27", 600, 60), talk("b", "2026-12-27", 630, 60)] },
    ];
    expect([...clashLosers(conflicts, new Set())]).toEqual([]);
  });
});
