import { describe, expect, test } from "bun:test";
import { toApiTalks, filterTalks } from "../shared/api-schedule";
import {
  assemblyFromEventPage,
  extrasFromIcal,
  extrasFromSchedule,
  type FrabSchedule,
  needsAssemblyLookup,
  parseIcal,
} from "../shared/extras";

const schedule: FrabSchedule = {
  schedule: {
    conference: {
      rooms: [
        { name: "access", assembly: { name: "CCC", slug: "ccc" } },
        { name: "Späti x Komona", assembly: { name: "Spätverkauf", slug: "spatverkauf" } },
      ],
      days: [
        {
          rooms: {
            access: [
              { guid: "g-curated", code: "ABC123", date: "2026-12-27T11:00:00+01:00", duration: "00:40", title: "Curated", room: "access" },
            ],
            "Späti x Komona": [
              {
                guid: "g-spaeti",
                code: "TZYZVG",
                date: "2026-12-27T22:00:00+01:00",
                duration: "01:30",
                title: "DJ Set",
                language: "en, de",
                persons: [{ public_name: "Franny" }],
                url: "https://events.ccc.de/congress/2026/hub/en/event/dj/",
              },
            ],
          },
        },
      ],
    },
  },
};

const ical = [
  "BEGIN:VCALENDAR",
  "BEGIN:VEVENT",
  "SUMMARY:Curated",
  "DTSTART:20261227T100000Z",
  "DTEND:20261227T104000Z",
  "UID:g-curated",
  "CATEGORIES:official,Security",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "SUMMARY:Permutation City\\, a talk",
  "DTSTART:20261227T110000Z",
  "DTEND:20261227T114500Z",
  "UID:g-sos",
  "CATEGORIES:official",
  "DESCRIPTION:Full details: https://events.ccc.de/congress/2026/hub/en/event/pc/\\n\\nDescription:\\nWhat if",
  "  consciousness was computable?",
  "LOCATION:TBA",
  "URL:https://events.ccc.de/congress/2026/hub/en/event/pc/",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "SUMMARY:NixOS Install Party",
  "DTSTART:20261228T130000Z",
  "DTEND:20261228T150000Z",
  "UID:g-asm",
  "CATEGORIES:",
  "LOCATION:",
  "URL:https://events.ccc.de/congress/2026/hub/en/event/nixos-install-party/",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "SUMMARY:Matrix meetup",
  "DTSTART:20261228T130000Z",
  "DTEND:20261228T140000Z",
  "UID:g-asm2",
  "LOCATION:Matrix Assembly",
  "URL:https://events.ccc.de/congress/2026/hub/en/event/matrix/",
  "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n");

describe("schedule.json", () => {
  test("keeps assembly-stage events, skips curated stages and halfnarp talks", () => {
    const { talks, guids } = extrasFromSchedule(schedule, new Set(["ABC123"]));
    expect([...guids]).toEqual(["g-curated", "g-spaeti"]);
    expect(talks).toHaveLength(1);
    expect(talks[0]).toMatchObject({
      event_id: "g-spaeti",
      kind: "assembly",
      track_id: "asm:spatverkauf",
      track_name: "Spätverkauf",
      room_id: "room:Späti x Komona",
      speaker_names: "Franny",
      language: "en",
      duration: 5400,
    });
  });
});

describe("iCal feed", () => {
  const events = parseIcal(ical);

  test("parses folded, escaped lines", () => {
    expect(events).toHaveLength(4);
    expect(events[1]).toMatchObject({ uid: "g-sos", summary: "Permutation City, a talk", categories: ["official"], location: "TBA" });
    expect(events[1].description).toContain("What if consciousness was computable?");
    expect(events[1].start?.toISOString()).toBe("2026-12-27T11:00:00.000Z");
  });

  test("official = self-organized, the rest are assembly events; known guids are skipped", () => {
    const known = new Set(["g-curated"]);
    expect(needsAssemblyLookup(events, known).map((e) => e.uid)).toEqual(["g-asm", "g-asm2"]);
    const talks = extrasFromIcal(events, known, new Map([["https://events.ccc.de/congress/2026/hub/en/event/nixos-install-party/", { slug: "nixos", name: "NixOS" }]]));
    expect(talks.map((t) => [t.event_id, t.kind, t.track_id, t.track_name, t.room_id])).toEqual([
      ["g-sos", "sos", "sos", "Self-organized sessions", "col:sos"],
      ["g-asm", "assembly", "asm:nixos", "NixOS", "col:assembly"],
      // No assembly from the page: the location stands in.
      ["g-asm2", "assembly", "asm:matrix-assembly", "Matrix Assembly", "col:assembly"],
    ]);
    expect(talks[0]).toMatchObject({ abstract: "What if consciousness was computable?", duration: 45 * 60, location: "TBA" });
  });

  test("assembly from the hub event page", () => {
    const html = `<a class="x" href="/congress/2026/hub/en/assembly/audio_area/">Audio &amp; Area</a>`;
    expect(assemblyFromEventPage(html)).toEqual({ slug: "audio_area", name: "Audio & Area" });
    expect(assemblyFromEventPage("<p>nothing</p>")).toBeNull();
  });
});

describe("API", () => {
  test("talks carry their kind and can be filtered by it", () => {
    const ctx = { timezone: "Europe/Berlin", tracks: {}, rooms: {} };
    const extras = extrasFromIcal(parseIcal(ical), new Set(["g-curated"]), new Map());
    const all = toApiTalks([{ event_id: "ABC123", title: "Curated" }, ...extras], ctx);
    expect(all.map((t) => t.talk.kind)).toEqual(["curated", "sos", "assembly", "assembly"]);
    expect(all[1].talk.room).toBe("TBA");
    expect(filterTalks(all, { kind: "curated,sos" }).map((t) => t.key)).toEqual(["ABC123", "g-sos"]);
  });
});
