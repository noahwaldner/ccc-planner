import { afterEach, describe, expect, test } from "bun:test";
import { conferenceMinute, formatTime } from "../shared/schedule";
import { hubList, loadExtras } from "../worker/extras";
import { type Built, type ListEntry, type ListStore, serveList } from "../worker/stale-cache";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A fake hub API with `total` events, answering each request after `delay` ms (shuffled a bit). */
function fakeHub(total: number, delay = 20) {
  const seen: string[] = [];
  let inflight = 0;
  let maxInflight = 0;
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = new URL(String(input instanceof Request ? input.url : input));
    seen.push(url.pathname + url.search);
    inflight++;
    maxInflight = Math.max(maxInflight, inflight);
    const page = Number(url.searchParams.get("page"));
    const size = Number(url.searchParams.get("pageSize"));
    // Later pages answer sooner, so in-order results can't come from arrival order.
    await sleep(delay + (20 - Math.min(page, 20)));
    inflight--;
    const data = Array.from({ length: Math.max(0, Math.min(size, total - (page - 1) * size)) }, (_, i) => ({ id: `e${(page - 1) * size + i}` }));
    return Response.json({ data, pagination: { page, page_size: size, total } });
  }) as typeof fetch;
  return { seen, maxInflight: () => maxInflight };
}

describe("hub paging", () => {
  test("all pages, in order, fetched in parallel after the first", async () => {
    const hub = fakeHub(933, 30);
    const t0 = performance.now();
    const events = await hubList<{ id: string }>("https://hub.example/api", "t", "events/");
    const ms = performance.now() - t0;
    expect(events.map((e) => e.id)).toEqual(Array.from({ length: 933 }, (_, i) => `e${i}`));
    expect(hub.seen.length).toBe(10);
    expect(hub.seen[0]).toContain("page=1");
    expect(hub.maxInflight()).toBeGreaterThan(1);
    expect(hub.maxInflight()).toBeLessThanOrEqual(6);
    // Serial would be ~10 × 30 ms and up; first page + two parallel rounds is well below.
    expect(ms).toBeLessThan(250);
  });

  test("one page is one request; an empty list stops at page 1", async () => {
    let hub = fakeHub(42);
    expect((await hubList("https://hub.example/api/", "t", "events/")).length).toBe(42);
    expect(hub.seen.length).toBe(1);
    hub = fakeHub(0);
    expect(await hubList("https://hub.example/api/", "t", "events/")).toEqual([]);
    expect(hub.seen.length).toBe(1);
  });

  test("bounded by MAX_PAGES (20) whatever the total says", async () => {
    const hub = fakeHub(1_000_000, 1);
    const events = await hubList("https://hub.example/api/", "t", "events/");
    expect(hub.seen.length).toBe(20);
    expect(events.length).toBe(2000);
  });

  test("keeps the query params on every page", async () => {
    const hub = fakeHub(150);
    await hubList("https://hub.example/api/", "t", "rooms/", [["id", "a"], ["id", "b"]]);
    expect(hub.seen.every((u) => u.includes("id=a&id=b"))).toBe(true);
  });

  test("a failing page fails the list (so the caller falls back to curated only)", async () => {
    fakeHub(500);
    const ok = globalThis.fetch;
    globalThis.fetch = (async (input: string) => (String(input).includes("page=3") ? new Response("no", { status: 500 }) : ok(input))) as typeof fetch;
    expect(hubList("https://hub.example/api/", "t", "events/")).rejects.toThrow("500");
  });
});

describe("loadExtras", () => {
  test("schedule.json and the hub list don't wait for halfnarp or each other", async () => {
    const started: Record<string, number> = {};
    const t0 = performance.now();
    globalThis.fetch = (async (input: string) => {
      const url = new URL(input);
      const what = url.pathname.endsWith("schedule.json") ? "schedule" : url.pathname.split("/").at(-2)!;
      started[what] ??= performance.now() - t0;
      await sleep(40);
      if (what === "schedule") return Response.json({ schedule: { conference: { rooms: [], days: [] } } });
      return Response.json({ data: what === "events" ? [{ id: "h1", kind: "sos", name: "SOS", schedule_start: "2026-12-28T12:00:00+01:00" }] : [], pagination: { page: 1, page_size: 100, total: 1 } });
    }) as typeof fetch;
    const env = { SCHEDULE_UPSTREAM: "https://x.example/schedule.json", HUB_API: "https://x.example/api/", HUB_API_TOKEN: "t" } as never;
    const result = await loadExtras(env, sleep(60).then(() => new Set<string>()));
    expect(started.schedule).toBeLessThan(10);
    expect(started.events).toBeLessThan(10);
    expect(result).toMatchObject({ complete: true, hub: true });
    expect(result.talks.map((t) => [t.event_id, t.kind])).toEqual([["h1", "sos"]]);
  });
});

/** An in-memory store with a controllable clock. */
function memoryStore(initial: ListEntry | null = null) {
  let entry = initial;
  const puts: ListEntry[] = [];
  const store: ListStore = {
    get: async () => entry,
    put: async (e) => {
      entry = e;
      puts.push(e);
    },
  };
  return { store, puts, current: () => entry };
}

function harness(initial: ListEntry | null, build: () => Promise<Built>, now = 1_000_000) {
  const mem = memoryStore(initial);
  const background: Promise<unknown>[] = [];
  let builds = 0;
  const serve = () =>
    serveList({
      key: `k${Math.random()}`,
      store: mem.store,
      build: () => {
        builds++;
        return build();
      },
      waitUntil: (p) => background.push(p),
      retrySeconds: 60,
      now: () => now,
    });
  return { mem, background, serve, builds: () => builds };
}

const fresh = (body: string, hub = true): Built => ({ body, hub, complete: true, ttlSeconds: 300 });

describe("stale-while-revalidate talk list", () => {
  test("a fresh copy is served without building", async () => {
    const h = harness({ body: "old", hub: true, freshUntil: 2_000_000 }, async () => fresh("new"));
    expect((await h.serve())?.body).toBe("old");
    expect(h.builds()).toBe(0);
  });

  test("an outdated copy is served right away and rebuilt in the background", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const h = harness({ body: "old", hub: true, freshUntil: 1 }, async () => {
      await gate;
      return fresh("new");
    });
    // Returns while the rebuild is still pending.
    expect((await h.serve())?.body).toBe("old");
    expect(h.background.length).toBe(1);
    expect(h.mem.current()?.body).toBe("old");
    release();
    await Promise.all(h.background);
    expect(h.mem.current()).toEqual({ body: "new", hub: true, freshUntil: 1_000_000 + 300_000 });
  });

  test("a failed rebuild keeps the old copy and retries in a minute", async () => {
    const h = harness({ body: "old", hub: true, freshUntil: 1 }, async () => null);
    expect((await h.serve())?.body).toBe("old");
    await Promise.all(h.background);
    expect(h.mem.current()).toEqual({ body: "old", hub: true, freshUntil: 1_000_000 + 60_000 });
  });

  test("a throwing rebuild keeps the old copy too", async () => {
    const h = harness({ body: "old", hub: true, freshUntil: 1 }, async () => {
      throw new Error("boom");
    });
    expect((await h.serve())?.body).toBe("old");
    await Promise.all(h.background);
    expect(h.mem.current()?.body).toBe("old");
  });

  test("a partial rebuild (hub down) doesn't replace a complete old copy", async () => {
    const h = harness({ body: "with hub", hub: true, freshUntil: 1 }, async () => ({ body: "curated only", hub: false, complete: false, ttlSeconds: 60 }));
    await h.serve();
    await Promise.all(h.background);
    expect(h.mem.current()).toMatchObject({ body: "with hub", hub: true });
  });

  test("no copy: the first visitor waits for the build; partial results get the short TTL", async () => {
    const h = harness(null, async () => ({ body: "curated only", hub: false, complete: false, ttlSeconds: 60 }));
    expect(await h.serve()).toEqual({ body: "curated only", hub: false, freshUntil: 1_000_000 + 60_000 });
    expect(h.background.length).toBe(0);
  });

  test("no copy and halfnarp down: null, nothing stored", async () => {
    const h = harness(null, async () => null);
    expect(await h.serve()).toBeNull();
    expect(h.mem.puts).toEqual([]);
  });

  test("concurrent requests in one isolate share one build", async () => {
    const mem = memoryStore(null);
    let builds = 0;
    const opts = {
      key: "shared",
      store: mem.store,
      build: async () => {
        builds++;
        await sleep(20);
        return fresh("new");
      },
      waitUntil: () => {},
      retrySeconds: 60,
    };
    const [a, b, c] = await Promise.all([serveList(opts), serveList(opts), serveList(opts)]);
    expect(builds).toBe(1);
    expect([a?.body, b?.body, c?.body]).toEqual(["new", "new", "new"]);
  });
});

describe("time formatting (formatters are reused per timezone)", () => {
  test("same results as a fresh formatter, for several timezones in any order", () => {
    const d = new Date("2026-12-27T23:30:00Z");
    for (const tz of ["Europe/Berlin", "UTC", "America/New_York", "Europe/Berlin"]) {
      expect(formatTime(d, tz)).toBe(new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit" }).format(d));
    }
    expect(conferenceMinute(d, "Europe/Berlin")).toEqual({ day: "2026-12-27", minuteOfDay: 24 * 60 + 30 });
    expect(conferenceMinute(d, "UTC")).toEqual({ day: "2026-12-27", minuteOfDay: 23 * 60 + 30 });
  });
});
