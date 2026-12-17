import { expect, test } from "bun:test";
import { buildCalendar, eventsFromHalfnarp, htmlToText } from "../shared/ics";

test("ics escapes text and adds the refresh interval", () => {
  const start = new Date("2026-12-27T11:00:00Z");
  const event = { key: "1", title: "Hello, world; again", description: "x", location: "Saal 1", start, end: new Date("2026-12-27T12:00:00Z") };
  const ics = buildCalendar([event], { name: "40C3", uidPrefix: "abc", eventId: "40C3", refreshMinutes: 60 });
  expect(ics).toContain("SUMMARY:Hello\\, world\\; again");
  expect(ics).toContain("UID:abc-1@ccc-planner-40C3\r\n");
  expect(ics).toContain("DTSTART:20261227T110000Z");
  expect(ics).toContain("REFRESH-INTERVAL;VALUE=DURATION:PT60M");
  expect(ics.match(/BEGIN:VEVENT/g)?.length).toBe(1);
  expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
});

test("live feed: only picked, scheduled talks, rooms mapped, HTML stripped", () => {
  const events = eventsFromHalfnarp(
    [
      { event_id: 1, title: "A", abstract: "<p>Hi &amp; bye</p>", room_id: 7, start_time: "2026-12-27T11:00:00Z", duration: 1800 },
      { event_id: 2, title: "B", start_time: "1970-01-01T00:00:00Z" },
      { event_id: 3, title: "C", start_time: "2026-12-27T12:00:00Z" },
    ],
    new Set(["1", "2"]),
    { "7": "Saal 1" },
  );
  expect(events.map((e) => e.key)).toEqual(["1"]);
  expect(events[0].location).toBe("Saal 1");
  expect(events[0].description).toBe("Hi & bye");
  expect(events[0].end.toISOString()).toBe("2026-12-27T11:30:00.000Z");
  expect(htmlToText("a<br>b &#228;&#x1F600;")).toBe("a b \u00e4\u{1F600}");
});
