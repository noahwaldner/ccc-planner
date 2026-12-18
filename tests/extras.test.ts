import { describe, expect, test } from "bun:test";
import { toApiTalks, filterTalks } from "../shared/api-schedule";
import { extrasFromHub, extrasFromSchedule, type FrabSchedule, type HubEvent, hubReferences } from "../shared/extras";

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
              { guid: "g-curated", code: "ABC123", slug: "40c3-1-curated", date: "2026-12-27T11:00:00+01:00", duration: "00:40", title: "Curated", room: "access" },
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

describe("schedule.json", () => {
  test("keeps assembly-stage events, skips curated stages and halfnarp talks", () => {
    const { talks, guids } = extrasFromSchedule(schedule, new Set(["ABC123"]));
    expect([...guids]).toEqual(["g-curated", "40c3-1-curated", "g-spaeti"]);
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

const hubEvents: HubEvent[] = [
  // Curated, already listed from halfnarp via schedule.json (same id, or at least the same slug).
  { id: "g-curated", kind: "official", name: "Curated", schedule_start: "2026-12-27T10:00:00Z", schedule_end: "2026-12-27T10:40:00Z" },
  { id: "other-id", slug: "40c3-1-curated", kind: "official", name: "Curated", schedule_start: "2026-12-27T10:00:00Z" },
  {
    id: "h-sos",
    kind: "sos",
    name: "Permutation City",
    location: "TBA",
    abstract: "What if",
    schedule_start: "2026-12-27T11:00:00Z",
    schedule_end: "2026-12-27T11:45:00Z",
    assembly_id: "a-sos",
    languages: [{ iso_639_1: "en", tag: "en" }],
    speakers: [{ display_name: "Samuel" }],
    short_url: "https://events.ccc.de/s/ABC/",
  },
  {
    id: "h-asm",
    kind: "assembly",
    name: "NixOS Install Party",
    schedule_start: "2026-12-28T13:00:00Z",
    schedule_end: "2026-12-28T15:00:00Z",
    assembly_id: "a-nix",
    room_id: "r-1",
  },
  { id: "h-lightning", kind: "lightning", name: "LT", schedule_start: "2026-12-28T12:00:00Z", schedule_end: "2026-12-28T12:05:00Z", room_id: "r-2" },
  { id: "h-internal", kind: "internal", name: "Angel meeting", schedule_start: "2026-12-28T12:00:00Z" },
  { id: "h-unscheduled", kind: "sos", name: "Someday" },
];

describe("hub API", () => {
  const skip = new Set(["g-curated", "40c3-1-curated"]);
  const lookup = {
    assemblies: new Map([["a-nix", { slug: "nixos", name: "NixOS" }]]),
    rooms: new Map([["r-1", "NixOS table"], ["r-2", "fork"]]),
    tracks: new Map(),
  };

  test("only looks up what the listed events use", () => {
    expect(hubReferences(hubEvents, skip)).toEqual({ assemblies: ["a-nix"], rooms: ["r-1", "r-2"], tracks: [] });
  });

  test("kinds, tracks and columns; known, internal and unscheduled events are left out", () => {
    const talks = extrasFromHub(hubEvents, skip, lookup);
    expect(talks.map((t) => [t.event_id, t.kind, t.track_id, t.track_name, t.room_id, t.location])).toEqual([
      ["h-sos", "sos", "sos", "Self-organized sessions", "col:sos", "TBA"],
      ["h-asm", "assembly", "asm:nixos", "NixOS", "col:assembly", "NixOS table"],
      ["h-lightning", "curated", "lightning", "Lightning talks", "room:fork", "fork"],
    ]);
    expect(talks[0]).toMatchObject({ abstract: "What if", language: "en", speaker_names: "Samuel", duration: 45 * 60, url: "https://events.ccc.de/s/ABC/" });
  });

  test("an assembly event without a known assembly is named after its room or location", () => {
    const [t] = extrasFromHub([{ ...hubEvents[3], assembly_id: null }], skip, lookup);
    expect([t.track_id, t.track_name]).toEqual(["asm:nixos-table", "NixOS table"]);
  });
});

describe("API", () => {
  test("talks carry their kind and can be filtered by it", () => {
    const ctx = { timezone: "Europe/Berlin", tracks: {}, rooms: {} };
    const extras = extrasFromHub(hubEvents, new Set(["g-curated", "40c3-1-curated"]), { assemblies: new Map(), rooms: new Map(), tracks: new Map() });
    const all = toApiTalks([{ event_id: "ABC123", title: "Curated" }, ...extras], ctx);
    expect(all.map((t) => t.talk.kind)).toEqual(["curated", "sos", "assembly", "curated"]);
    expect(all[1].talk.room).toBe("TBA");
    expect(filterTalks(all, { kind: "curated,sos" }).map((t) => t.key)).toEqual(["ABC123", "h-sos", "h-lightning"]);
  });
});

describe("loadExtras (fake hub)", () => {
  const base = "https://api.example.org/congress/2026/";
  const env = { SCHEDULE_UPSTREAM: `${base}schedule.json`, HUB_API: base, HUB_API_TOKEN: "t0ken" } as never;
  const sos = (i: number): HubEvent => ({ id: `sos-${i}`, kind: "sos", name: `S${i}`, schedule_start: "2026-12-27T11:00:00Z" });

  test("pages through /events/, sends the token, and works without one", async () => {
    const { loadExtras } = await import("../worker/extras");
    const seen: string[] = [];
    const real = globalThis.fetch;
    globalThis.fetch = (async (input: string, init?: RequestInit) => {
      const url = new URL(input);
      seen.push(`${url.pathname}?${url.searchParams} ${(init?.headers as Record<string, string>)?.authorization ?? "-"}`);
      if (url.pathname.endsWith("schedule.json")) return Response.json(schedule);
      if (url.pathname.endsWith("/events/")) {
        const page = Number(url.searchParams.get("page"));
        const data = page === 1 ? Array.from({ length: 100 }, (_, i) => sos(i)) : [sos(100), sos(101)];
        return Response.json({ data, pagination: { page, page_size: 100, total: 102 } });
      }
      return Response.json({ data: [], pagination: { page: 1, page_size: 100, total: 0 } });
    }) as typeof fetch;
    try {
      const r = await loadExtras(env, new Set(["ABC123"]));
      expect(r.complete).toBe(true);
      expect(r.hub).toBe(true);
      expect(r.talks.filter((t) => t.kind === "sos")).toHaveLength(102);
      expect(r.talks.some((t) => t.event_id === "g-spaeti")).toBe(true);
      expect(seen.filter((s) => s.includes("/events/"))).toEqual([
        "/congress/2026/events/?pageSize=100&page=1 Bearer t0ken",
        "/congress/2026/events/?pageSize=100&page=2 Bearer t0ken",
      ]);

      const noToken = await loadExtras({ ...(env as object), HUB_API_TOKEN: undefined } as never, new Set(["ABC123"]));
      expect(noToken.talks.map((t) => t.event_id)).toEqual(["g-spaeti"]);
      // Without the hub's events, saves must not treat picked hub events as unknown.
      expect(noToken.hub).toBe(false);
    } finally {
      globalThis.fetch = real;
    }
  });
});
