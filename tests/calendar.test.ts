import { Database } from "bun:sqlite";
import { afterEach, beforeEach, expect, setSystemTime, test } from "bun:test";
import event from "../config/event.json";
import { sqliteAsD1 } from "../server/d1";
import { migrate } from "../server/migrate";
import { installGlobals } from "../server/platform";
import app from "../worker/app";
import { SESSION_COOKIE, sessionToken } from "../worker/auth";
import { type PlatformEnv, withEvent } from "../worker/env";

const HASH = "a".repeat(64);
const SECRET = "s".repeat(32);
const realFetch = globalThis.fetch;
const realWarn = console.warn;

/** Each test starts an hour later, because the app keeps the parsed talk list in memory for five minutes. */
let clock = Date.now();
let halfnarpUp: boolean;
let hubUp: boolean;
let scheduleUp: boolean;
let scheduleDays: unknown;
let upstreamRequests: number;

/** Stands in for halfnarp, schedule.json and the hub API; tests never contact the real ones. */
async function fakeUpstreams(input: string | URL | Request): Promise<Response> {
  upstreamRequests++;
  const url = input instanceof Request ? input.url : String(input);
  if (url === event.halfnarpUpstream) {
    if (!halfnarpUp) return new Response("[]", { status: 503 });
    return Response.json([{ event_id: 1, title: "Curated talk", start_time: "2026-12-27T11:00:00+01:00", duration: 3600 }]);
  }
  if (url === event.scheduleUpstream) {
    return scheduleUp ? Response.json({ schedule: { conference: { days: scheduleDays } } }) : new Response("down", { status: 503 });
  }
  if (!url.startsWith(event.hubApi)) throw new Error(`unexpected request: ${url}`);
  if (!hubUp) return new Response("down", { status: 503 });
  const data = new URL(url).pathname.endsWith("/events/")
    ? [{ id: "sos-1", kind: "sos", name: "Self-organized talk", schedule_start: "2026-12-27T14:00:00+01:00" }]
    : [];
  return Response.json({ data, pagination: { page: 1, page_size: 100, total: data.length } });
}

beforeEach(() => {
  clock += 3_600_000;
  setSystemTime(new Date(clock));
  halfnarpUp = true;
  hubUp = true;
  scheduleUp = true;
  scheduleDays = [];
  upstreamRequests = 0;
  installGlobals(); // also empties the talk list cache
  globalThis.fetch = fakeUpstreams as typeof fetch;
  console.warn = () => {};
});

afterEach(() => {
  globalThis.fetch = realFetch;
  console.warn = realWarn;
  setSystemTime();
});

function memberWith(picks: (number | string)[], token = "token") {
  const db = new Database(":memory:");
  migrate(db, "migrations");
  db.run("INSERT INTO users (id, event_id, name, login_key, share_hash, talk_ids) VALUES ('u', ?, 'Test', 'KEY', ?, ?)", [
    event.eventId,
    HASH,
    JSON.stringify(picks),
  ]);
  const env = withEvent({ DB: sqliteAsD1(db), SESSION_SECRET: SECRET, HUB_API_TOKEN: token } as unknown as PlatformEnv, event);
  const ctx = { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext;
  const feed = async () => {
    const res = await app.fetch(new Request(`https://planner.example.org/api/calendar/${HASH}.ics`), env, ctx);
    const body = await res.text();
    return { status: res.status, titles: [...body.matchAll(/SUMMARY:(.*)\r/g)].map((m) => m[1]) };
  };
  /** Saves picks like the web app does; returns the picks the server kept. */
  const save = async (talk_ids: (number | string)[]) => {
    const { session_version } = db.query("SELECT session_version FROM users").get() as { session_version: number };
    const cookie = `${SESSION_COOKIE}=${await sessionToken(SECRET, "KEY", session_version)}`;
    const res = await app.fetch(
      new Request("https://planner.example.org/api/me", { method: "PUT", headers: { cookie }, body: JSON.stringify({ talk_ids }) }),
      env,
      ctx,
    );
    return ((await res.json()) as { talk_ids: (number | string)[] }).talk_ids;
  };
  const block = () => db.run("UPDATE users SET revoked_at = '2026-12-27T00:00:00Z'");
  return { feed, save, block };
}

const feedFor = (picks: (number | string)[], token?: string) => memberWith(picks, token).feed;

test("the feed has picked curated and self-organized talks", async () => {
  expect(await feedFor([1, "sos-1"])()).toEqual({ status: 200, titles: ["Curated talk", "Self-organized talk"] });
});

test("the feed fails when a picked talk is missing because the hub is down", async () => {
  hubUp = false;
  const feed = feedFor([1, "sos-1"]);
  expect((await feed()).status).toBe(502);
  // The second answer comes from the cached partial list.
  hubUp = true;
  expect((await feed()).status).toBe(502);
});

test("the feed fails when a picked talk is missing because schedule.json is down", async () => {
  scheduleUp = false;
  expect((await feedFor([1, "sos-1"])()).status).toBe(502);
});

test("the feed fails when a picked talk is missing because schedule.json is malformed", async () => {
  scheduleDays = [{ rooms: { "Room X": 5 } }];
  expect((await feedFor([1, "sos-1"])()).status).toBe(502);
});

test("the feed recovers a minute after the hub is back", async () => {
  hubUp = false;
  const feed = feedFor([1, "sos-1"]);
  expect((await feed()).status).toBe(502);
  hubUp = true;
  setSystemTime(new Date(Date.now() + 61_000));
  expect(await feed()).toEqual({ status: 200, titles: ["Curated talk", "Self-organized talk"] });
});

test("a complete talk list is reused for almost five minutes", async () => {
  const feed = feedFor([1, "sos-1"]);
  await feed();
  const before = upstreamRequests;
  expect(before).toBeGreaterThan(0);
  setSystemTime(new Date(Date.now() + 290_000));
  expect((await feed()).status).toBe(200);
  expect(upstreamRequests).toBe(before);
});

test("the feed still works during a hub outage when no pick is missing", async () => {
  hubUp = false;
  expect(await feedFor([1])()).toEqual({ status: 200, titles: ["Curated talk"] });
});

test("a withdrawn talk leaves the feed when every source is up", async () => {
  const feed = feedFor([1, "withdrawn"]);
  const expected = { status: 200, titles: ["Curated talk"] };
  expect(await feed()).toEqual(expected);
  expect(await feed()).toEqual(expected);
});

test("without a hub token, a pick from the hub doesn't break the feed", async () => {
  expect(await feedFor([1, "sos-1"], "")()).toEqual({ status: 200, titles: ["Curated talk"] });
});

test("the feed fails when halfnarp is down", async () => {
  halfnarpUp = false;
  expect((await feedFor([1])()).status).toBe(502);
});

test("a blocked member's feed is gone", async () => {
  const { feed, block } = memberWith([1]);
  expect((await feed()).status).toBe(200);
  block();
  expect(await feed()).toEqual({ status: 404, titles: [] });
});

test("saving during a hub outage keeps self-organized talks", async () => {
  hubUp = false;
  expect(await memberWith([]).save([1, "sos-1"])).toEqual([1, "sos-1"]);
});

test("saving from a cached partial list keeps self-organized talks", async () => {
  hubUp = false;
  const { feed, save } = memberWith([1]);
  await feed(); // fills the cache
  expect(await save([1, "sos-1"])).toEqual([1, "sos-1"]);
});

test("saving from a cached complete list drops unknown talks", async () => {
  const { feed, save } = memberWith([1]);
  await feed(); // fills the cache
  expect(await save([1, "sos-1", "unknown"])).toEqual([1, "sos-1"]);
});
