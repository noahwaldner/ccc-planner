/**
 * Stale-while-revalidate for the merged talk list. A cold build fetches halfnarp, schedule.json and ~10 pages
 * of the hub API (seconds), so a visitor should only ever wait for it when there is no copy at all: an
 * outdated copy is served right away and rebuilt in the background (`waitUntil`).
 */

export interface ListEntry {
  body: string;
  /** The hub API's events are in it. */
  hub: boolean;
  /** Epoch ms after which the copy is outdated (still served, but rebuilt). */
  freshUntil: number;
}

/** A freshly built list; null when halfnarp itself is down. */
export type Built = { body: string; hub: boolean; complete: boolean; ttlSeconds: number } | null;

export interface ListStore {
  get(): Promise<ListEntry | null>;
  put(entry: ListEntry): Promise<void>;
}

export interface ServeOptions {
  /** Stable id of the cache entry; concurrent requests in one isolate share one build per key. */
  key: string;
  store: ListStore;
  build: () => Promise<Built>;
  waitUntil: (p: Promise<unknown>) => void;
  /** How soon to try again when a rebuild failed (or came back partial) and the old copy was kept. */
  retrySeconds: number;
  now?: () => number;
}

/** Builds in flight in this isolate, so a burst of requests doesn't start a crawl each. */
const inflight = new Map<string, Promise<ListEntry | null>>();

/**
 * The talk list: the cached copy if there is one (rebuilt in the background once outdated), otherwise a
 * build the caller waits for. Null only when nothing is cached and halfnarp is down.
 */
export async function serveList(opts: ServeOptions): Promise<ListEntry | null> {
  const now = opts.now ?? Date.now;
  const cached = await opts.store.get();
  if (cached && cached.freshUntil > now()) return cached;
  const job = rebuild(opts, cached);
  if (cached) {
    opts.waitUntil(job);
    return cached;
  }
  return job;
}

function rebuild(opts: ServeOptions, stale: ListEntry | null): Promise<ListEntry | null> {
  const running = inflight.get(opts.key);
  if (running) return running;
  const job = runBuild(opts, stale).finally(() => inflight.delete(opts.key));
  inflight.set(opts.key, job);
  return job;
}

async function runBuild(opts: ServeOptions, stale: ListEntry | null): Promise<ListEntry | null> {
  const now = opts.now ?? Date.now;
  let built: Built;
  try {
    built = await opts.build();
  } catch (err) {
    console.warn("talk list rebuild failed", err);
    built = null;
  }
  // Keep a good old copy over a failed or partial rebuild (hub or schedule.json down): dropping the
  // assembly events and sessions from everyone's list would be worse than a list a few minutes old.
  if (stale && (!built || !built.complete)) {
    const kept = { ...stale, freshUntil: now() + opts.retrySeconds * 1000 };
    await opts.store.put(kept).catch((err) => console.warn("couldn't store the talk list", err));
    return kept;
  }
  if (!built) return null;
  const entry: ListEntry = { body: built.body, hub: built.hub, freshUntil: now() + built.ttlSeconds * 1000 };
  await opts.store.put(entry).catch((err) => console.warn("couldn't store the talk list", err));
  return entry;
}
