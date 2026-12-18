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

/** All pages of a hub API list (`path` relative to the API base, e.g. "events/"). */
async function hubList<T>(base: string, token: string, path: string, params: [string, string][] = []): Promise<T[]> {
  const out: T[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const url = new URL(path, base.endsWith("/") ? base : `${base}/`);
    for (const [k, v] of params) url.searchParams.append(k, v);
    url.searchParams.set("pageSize", String(PAGE_SIZE));
    url.searchParams.set("page", String(page));
    const res = await fetchJson<Paged<T>>(url.toString(), token);
    out.push(...res.data);
    if (res.data.length === 0 || res.pagination.total <= page * res.pagination.page_size) break;
  }
  return out;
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
 */
export async function loadExtras(
  env: Env,
  curatedIds: Set<string>,
): Promise<{ talks: HalfnarpTalk[]; complete: boolean; hub: boolean }> {
  const scheduleUrl = env.SCHEDULE_UPSTREAM;
  const hubBase = env.HUB_API;
  const token = env.HUB_API_TOKEN;
  if (!scheduleUrl) return { talks: [], complete: true, hub: false };

  let schedule: FrabSchedule;
  try {
    schedule = await fetchJson<FrabSchedule>(scheduleUrl);
  } catch (err) {
    console.warn("schedule.json failed", err);
    return { talks: [], complete: false, hub: false };
  }
  const fromSchedule = extrasFromSchedule(schedule, curatedIds);
  if (!hubBase || !token) return { talks: fromSchedule.talks, complete: true, hub: false };

  try {
    const events = await hubList<HubEvent>(hubBase, token, "events/");
    // schedule.json guids are hub event ids: everything it has (curated talks too) is already listed.
    const skip = new Set([...curatedIds, ...fromSchedule.guids]);
    const lookup = await hubLookup(hubBase, token, events, skip);
    return { talks: [...fromSchedule.talks, ...extrasFromHub(events, skip, lookup)], complete: true, hub: true };
  } catch (err) {
    console.warn("hub API failed", err);
    return { talks: fromSchedule.talks, complete: false, hub: false };
  }
}
