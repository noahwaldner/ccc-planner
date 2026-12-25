import { extrasFromHub, extrasFromSchedule, type FrabSchedule, type HubEvent, type HubLookup, hubReferences } from "../shared/extras";
import type { HalfnarpTalk } from "../shared/types";
import type { Env } from "./env";

/** Each request gets this long before we give up on it (the curated list still loads). */
const TIMEOUT_MS = 10_000;
/** The hub API's largest page. */
const PAGE_SIZE = 100;
/** Safety cap per list (100 pages = 10,000 events; a congress has ~1,000). Keeps subrequests bounded. */
const MAX_PAGES = 20;
/** Ids per `?id=` lookup request, so the URL stays short. */
const ID_BATCH = 50;

async function fetchJson<T>(url: string, token?: string): Promise<T> {
  const headers: Record<string, string> = { accept: "application/json" };
  if (token) headers.authorization = `Bearer ${token}`;
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`${new URL(url).pathname} answered ${res.status}`);
  return res.json() as Promise<T>;
}

interface Paged<T> {
  data: T[];
  pagination: { page: number; page_size: number; total: number };
}

/** Hub requests in flight at once per list (Workers allow 6 open connections per invocation). */
const PAGE_CONCURRENCY = 6;

/** `fn` over `items` with at most `limit` running at once; results in input order. */
async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

/**
 * All pages of a hub API list (`path` relative to the API base, e.g. "events/"). The first page says how
 * many there are; the rest are fetched in parallel (one after the other, ~10 pages of ~0.6 s each took ~6 s).
 * At most MAX_PAGES pages; events come back in page order.
 */
export async function hubList<T>(base: string, token: string, path: string, params: [string, string][] = []): Promise<T[]> {
  const pageUrl = (page: number) => {
    const url = new URL(path, base.endsWith("/") ? base : `${base}/`);
    for (const [k, v] of params) url.searchParams.append(k, v);
    url.searchParams.set("pageSize", String(PAGE_SIZE));
    url.searchParams.set("page", String(page));
    return url.toString();
  };
  const first = await fetchJson<Paged<T>>(pageUrl(1), token);
  const pageSize = first.pagination.page_size || PAGE_SIZE;
  const pages = first.data.length === 0 ? 1 : Math.min(MAX_PAGES, Math.ceil(first.pagination.total / pageSize));
  const rest = Array.from({ length: Math.max(0, pages - 1) }, (_, i) => i + 2);
  const more = await mapLimit(rest, PAGE_CONCURRENCY, (page) => fetchJson<Paged<T>>(pageUrl(page), token));
  return [first, ...more].flatMap((res) => res.data);
}

/** Only the given ids of a hub list, in batches. */
async function hubByIds<T>(base: string, token: string, path: string, ids: (string | number)[]): Promise<T[]> {
  const batches: (string | number)[][] = [];
  for (let i = 0; i < ids.length; i += ID_BATCH) batches.push(ids.slice(i, i + ID_BATCH));
  const results = await Promise.all(batches.map((b) => hubList<T>(base, token, path, b.map((id) => ["id", String(id)]))));
  return results.flat();
}

/** Names behind the events' assembly, room and track ids. A failed lookup just leaves names out. */
async function hubLookup(base: string, token: string, events: HubEvent[], skip: Set<string>): Promise<HubLookup> {
  const refs = hubReferences(events, skip);
  const [assemblies, rooms, tracks] = await Promise.all([
    hubByIds<{ id: string; slug: string; name: string }>(base, token, "assemblies/", refs.assemblies).catch(() => []),
    hubByIds<{ id: string; name: string }>(base, token, "rooms/", refs.rooms).catch(() => []),
    hubByIds<{ id: number; name: string; color?: string | null }>(base, token, "conference/tracks/", refs.tracks).catch(() => []),
  ]);
  return {
    assemblies: new Map(assemblies.map((a) => [a.id, { slug: a.slug, name: a.name }])),
    rooms: new Map(rooms.map((r) => [r.id, r.name])),
    tracks: new Map(tracks.map((t) => [t.id, { name: t.name, color: t.color }])),
  };
}

/**
 * Assembly events, self-organized sessions and lightning talks, as halfnarp-shaped talks.
 * schedule.json (public) gives the assembly-stage events; the hub API (needs HUB_API_TOKEN) everything else.
 * `complete` is false when a source failed, so the caller can cache the result for less time. `hub` is true
 * only when the hub API's events are in: without them, the list can't say whether a hub event id exists.
 *
 * schedule.json and the hub's event list are fetched at the same time, and `curatedIds` may still be loading
 * (halfnarp is fetched in parallel too): a cold load takes as long as the slowest source, not their sum.
 */
export async function loadExtras(
  env: Env,
  curatedIds: Set<string> | Promise<Set<string>>,
): Promise<{ talks: HalfnarpTalk[]; complete: boolean; hub: boolean }> {
  const scheduleUrl = env.SCHEDULE_UPSTREAM;
  const hubBase = env.HUB_API;
  const token = env.HUB_API_TOKEN;
  if (!scheduleUrl) return { talks: [], complete: true, hub: false };

  // Settled up front, so a failure of one is never an unhandled rejection while we wait for the other.
  const scheduleP = settle(fetchJson<FrabSchedule>(scheduleUrl));
  const eventsP = hubBase && token ? settle(hubList<HubEvent>(hubBase, token, "events/")) : null;

  const schedule = await scheduleP;
  if (!schedule.ok) {
    console.warn("schedule.json failed", schedule.error);
    return { talks: [], complete: false, hub: false };
  }
  const curated = await curatedIds;
  const fromSchedule = extrasFromSchedule(schedule.value, curated);
  if (!eventsP || !hubBase || !token) return { talks: fromSchedule.talks, complete: true, hub: false };

  try {
    const events = await eventsP;
    if (!events.ok) throw events.error;
    // schedule.json guids are hub event ids: everything it has (curated talks too) is already listed.
    const skip = new Set([...curated, ...fromSchedule.guids]);
    const lookup = await hubLookup(hubBase, token, events.value, skip);
    return { talks: [...fromSchedule.talks, ...extrasFromHub(events.value, skip, lookup)], complete: true, hub: true };
  } catch (err) {
    console.warn("hub API failed", err);
    return { talks: fromSchedule.talks, complete: false, hub: false };
  }
}

export type Settled<T> = { ok: true; value: T } | { ok: false; error: unknown };
/** A promise that never rejects: its value or its error. */
export const settle = <T>(p: Promise<T>): Promise<Settled<T>> =>
  p.then(
    (value) => ({ ok: true as const, value }),
    (error: unknown) => ({ ok: false as const, error }),
  );
