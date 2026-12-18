import {
  type Assembly,
  assemblyFromEventPage,
  extrasFromIcal,
  extrasFromSchedule,
  type FrabSchedule,
  needsAssemblyLookup,
  parseIcal,
} from "../shared/extras";
import type { HalfnarpTalk } from "../shared/types";
import type { Env } from "./env";

/** Each upstream gets this long before we give up on it (the curated list still loads). */
const TIMEOUT_MS = 10_000;
/**
 * Event pages fetched per refresh to find assembly names. Keeps a cold start well below the Workers
 * subrequest limit (50 on the free plan); the rest are looked up on the next refresh.
 */
const MAX_PAGE_LOOKUPS = 30;
const PAGE_CONCURRENCY = 6;

/** Event page URL -> its assembly (null: the page names none). Per isolate; assemblies don't change. */
const assemblyMemo = new Map<string, Assembly | null>();

async function fetchText(url: string, accept: string): Promise<string> {
  const res = await fetch(url, { headers: { accept }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`${url} answered ${res.status}`);
  return res.text();
}

/** Only hub pages next to the configured feed are fetched (api.events.ccc.de -> events.ccc.de). */
function allowedPage(feed: string, page: string): boolean {
  try {
    const feedHost = new URL(feed).host;
    const url = new URL(page);
    return url.protocol === "https:" && (url.host === feedHost || url.host === feedHost.replace(/^api\./, ""));
  } catch {
    return false;
  }
}

async function lookUpAssemblies(feed: string, urls: string[]): Promise<Map<string, Assembly>> {
  const todo = urls.filter((u) => !assemblyMemo.has(u) && allowedPage(feed, u)).slice(0, MAX_PAGE_LOOKUPS);
  const queue = [...todo];
  const worker = async () => {
    for (let url = queue.shift(); url; url = queue.shift()) {
      try {
        assemblyMemo.set(url, assemblyFromEventPage(await fetchText(url, "text/html")));
      } catch {
        // try again on the next refresh
      }
    }
  };
  await Promise.all(Array.from({ length: PAGE_CONCURRENCY }, worker));
  const out = new Map<string, Assembly>();
  for (const url of urls) {
    const a = assemblyMemo.get(url);
    if (a) out.set(url, a);
  }
  return out;
}

/**
 * Assembly events and self-organized sessions, as halfnarp-shaped talks. `complete` is false when a
 * source failed, so the caller can cache the result for less time.
 */
export async function loadExtras(env: Env, curatedIds: Set<string>): Promise<{ talks: HalfnarpTalk[]; complete: boolean }> {
  const scheduleUrl = env.SCHEDULE_UPSTREAM;
  const icalUrl = env.ICAL_UPSTREAM;
  if (!scheduleUrl && !icalUrl) return { talks: [], complete: true };

  const [schedule, ical] = await Promise.allSettled([
    scheduleUrl ? fetchText(scheduleUrl, "application/json").then((t) => JSON.parse(t) as FrabSchedule) : Promise.resolve(null),
    icalUrl ? fetchText(icalUrl, "text/calendar").then(parseIcal) : Promise.resolve(null),
  ]);
  let complete = schedule.status === "fulfilled" && ical.status === "fulfilled";

  const fromSchedule =
    schedule.status === "fulfilled" && schedule.value ? extrasFromSchedule(schedule.value, curatedIds) : { talks: [], guids: new Set<string>() };
  const talks = [...fromSchedule.talks];

  if (ical.status === "fulfilled" && ical.value && icalUrl) {
    const known = new Set([...curatedIds, ...fromSchedule.guids]);
    // The feed has the curated talks too, under their guid; only schedule.json links those to halfnarp's ids.
    // Without it they'd show up twice, so the feed is skipped.
    if (schedule.status === "fulfilled" && schedule.value) {
      const lookups = needsAssemblyLookup(ical.value, known).map((e) => e.url);
      const assemblies = await lookUpAssemblies(icalUrl, lookups);
      if (lookups.some((u) => !assemblyMemo.has(u) && allowedPage(icalUrl, u))) complete = false;
      talks.push(...extrasFromIcal(ical.value, known, assemblies));
    }
  }
  if (!complete) console.warn("some event sources failed", schedule.status, ical.status);
  return { talks, complete };
}
