import { Hono } from "hono";
import { buildCalendar, eventsFromHalfnarp } from "../shared/ics";
import { cleanPreferences, favouriteSubset, type HalfnarpTalk, type Me, type SharedSelection, type TalkId, type TeamPerson } from "../shared/types";
import { loginCode, shareHash } from "./auth";
import { getSettings } from "./settings";
import { type AppEnv, type C, type Env, NOW_SQL, readJson } from "./env";
import { loadExtras, settle } from "./extras";
import { type Built, type ListStore, serveList } from "./stale-cache";
import { writeLimit } from "./session";

/** Hard cap; a selection can't be larger than the talk list (~200 curated talks plus a few hundred other events). */
export const MAX_TALKS = 1000;
const TALKS_TTL_SECONDS = 300;
/** Cache time when an extra source (assembly events, SOS) failed, so it's retried soon. */
const PARTIAL_TTL_SECONDS = 60;

export function parseTalkIds(value: unknown): TalkId[] | null {
  if (!Array.isArray(value) || value.length > MAX_TALKS) return null;
  const out: TalkId[] = [];
  const seen = new Set<string>();
  for (const v of value) {
    const ok = (typeof v === "number" && Number.isInteger(v)) || (typeof v === "string" && v.length > 0 && v.length <= 64);
    if (!ok) return null;
    const key = String(v);
    if (!seen.has(key)) {
      seen.add(key);
      out.push(v);
    }
  }
  return out;
}

const HASH_RE = /^[0-9a-f]{64}$/;

/**
 * halfnarp's update_url may come back as http://; its own client rewrites it to https. We use the
 * upstream's protocol (https in production) and only accept URLs on the upstream host.
 */
function safeUpdateUrl(env: Env, raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    const upstream = new URL(env.HALFNARP_UPSTREAM);
    const url = new URL(raw);
    if (url.host !== upstream.host) return null;
    url.protocol = upstream.protocol;
    return url.toString();
  } catch {
    return null;
  }
}

/**
 * Push a member's picks to the official halfnarp (same calls as its own frontend: POST once, then PUT to
 * update_url). Returns the public hashed_uid used in https://halfnarp.events.ccc.de/#<hash>.
 */
async function pushUpstream(env: Env, userId: string, updateUrl: string | null, talkIds: TalkId[]): Promise<string> {
  const body = JSON.stringify({ talk_ids: talkIds });
  const headers = { "content-type": "application/json", accept: "application/json" };
  const res = updateUrl
    ? await fetch(updateUrl, { method: "PUT", body, headers })
    : await fetch(`${env.HALFNARP_UPSTREAM.replace(/\/$/, "")}/`, { method: "POST", body, headers });
  if (!res.ok) throw new Error(`halfnarp answered ${res.status}`);
  const data = (await res.json()) as { update_url?: string; hashed_uid?: string };
  const hash = data.hashed_uid?.toLowerCase();
  if (!hash || !HASH_RE.test(hash)) throw new Error("halfnarp sent no share hash");
  await env.DB.prepare(
    "UPDATE users SET upstream_hash = ?, upstream_update_url = COALESCE(?, upstream_update_url) WHERE id = ?",
  )
    .bind(hash, safeUpdateUrl(env, data.update_url), userId)
    .run();
  return hash;
}

/**
 * After a save: once a member has an official halfnarp link, keep it in sync so the link shows their
 * current picks. With FORWARD_VOTES=true every member is sent upstream, link or not.
 */
async function syncUpstream(env: Env, userId: string, updateUrl: string | null, talkIds: TalkId[]) {
  const keepLinkInSync = updateUrl !== null && (await getSettings(env)).halfnarpLink;
  if (!keepLinkInSync && env.FORWARD_VOTES !== "true") return;
  try {
    await pushUpstream(env, userId, updateUrl, talkIds);
  } catch (err) {
    console.warn("upstream sync failed", err);
  }
}

// ---------------------------------------------------------------- talk list (original halfnarp API)

/** GET /-/talkpreferences: same contract as tomster/halfnarp, proxied from the upstream instance. */
export const halfnarp = new Hono<AppEnv>();

/**
 * The talk list (JSON text, halfnarp format), from the edge cache when possible: halfnarp's curated talks
 * plus the assembly events and self-organized sessions from the hub (with `kind`). Null if halfnarp is down;
 * if only the hub is down, it's the curated talks alone for a minute.
 */
export async function loadTalkList(c: C): Promise<string | null> {
  return (await loadTalkData(c))?.body ?? null;
}

/** Response headers on the cached list: "1" when it includes the hub API's events; when it's outdated (epoch ms). */
const HUB_HEADER = "x-ccc-planner-hub";
const FRESH_HEADER = "x-ccc-planner-fresh-until";
/**
 * How long the edge cache keeps a list at all. Past its TTL it's still served (once) while a new one is built
 * in the background, so a visitor only waits for the upstream crawl when a colo has no copy for this long.
 */
const STALE_TTL_SECONDS = 7 * 24 * 3600;

/** The talk list plus whether the hub's events are in it. */
async function loadTalkData(c: C): Promise<{ body: string; hub: boolean } | null> {
  const upstream = c.env.HALFNARP_UPSTREAM;
  const cache = (caches as unknown as { default: Cache }).default;
  // Keyed by all sources, so changing one in event.json doesn't serve a stale merge.
  const keyUrl = new URL(upstream);
  keyUrl.searchParams.set("ccc-planner", [c.env.SCHEDULE_UPSTREAM ?? "", c.env.HUB_API && c.env.HUB_API_TOKEN ? c.env.HUB_API : ""].join("|"));
  const cacheKey = new Request(keyUrl.toString(), { method: "GET" });
  const store: ListStore = {
    async get() {
      const hit = await cache.match(cacheKey);
      if (!hit) return null;
      // Entries from before this header existed count as outdated: served, then rebuilt.
      const freshUntil = Number(hit.headers.get(FRESH_HEADER) ?? 0) || 0;
      return { body: await hit.text(), hub: hit.headers.get(HUB_HEADER) === "1", freshUntil };
    },
    // The edge cache copy needs a public header, otherwise the Cache API refuses to store it.
    put: (entry) =>
      cache.put(
        cacheKey,
        new Response(entry.body, {
          headers: {
            "content-type": "application/json",
            "cache-control": `public, max-age=${STALE_TTL_SECONDS}`,
            [HUB_HEADER]: entry.hub ? "1" : "0",
            [FRESH_HEADER]: String(entry.freshUntil),
          },
        }),
      ),
  };
  const entry = await serveList({
    key: cacheKey.url,
    store,
    build: () => buildTalkList(c.env),
    waitUntil: (p) => c.executionCtx.waitUntil(p),
    retrySeconds: PARTIAL_TTL_SECONDS,
  });
  return entry && { body: entry.body, hub: entry.hub };
}

/**
 * Build the merged list from the upstreams: halfnarp, schedule.json and the hub API all at once. Null if
 * halfnarp is down; if only an extra source is down, the rest with a short TTL (`complete: false`).
 */
async function buildTalkList(env: Env): Promise<Built> {
  const curatedP = fetch(env.HALFNARP_UPSTREAM, { headers: { accept: "application/json" } }).then(async (res) => {
    if (!res.ok) return null;
    const body = await res.text();
    let talks: HalfnarpTalk[] | null = null;
    try {
      talks = JSON.parse(body) as HalfnarpTalk[];
    } catch {
      // passed on as-is below, like before
    }
    return { body, talks };
  });
  // The extras don't need halfnarp's list until they're fetched; an empty set when it's down (result unused).
  const extrasP = settle(
    loadExtras(
      env,
      curatedP.then(
        (r) => new Set((r?.talks ?? []).map((t) => String(t.event_id))),
        () => new Set<string>(),
      ),
    ),
  );

  const curated = await curatedP.catch(() => null);
  if (!curated) return null;
  if (!curated.talks) {
    console.warn("halfnarp sent no JSON list");
    return { body: curated.body, hub: false, complete: false, ttlSeconds: PARTIAL_TTL_SECONDS };
  }
  const extras = await extrasP;
  if (!extras.ok) {
    console.warn("couldn't add assembly events and self-organized sessions", extras.error);
    return { body: curated.body, hub: false, complete: false, ttlSeconds: PARTIAL_TTL_SECONDS };
  }
  const { talks, complete, hub } = extras.value;
  return {
    body: talks.length ? JSON.stringify([...curated.talks, ...talks]) : curated.body,
    hub,
    complete,
    ttlSeconds: complete ? TALKS_TTL_SECONDS : PARTIAL_TTL_SECONDS,
  };
}

/** The parsed talk list, memoised per isolate. Null if it can't be loaded and nothing is memoised. */
let talkMemo: { talks: HalfnarpTalk[]; ids: Set<string>; curated: Set<string>; hub: boolean; until: number } | null = null;
async function talkMemoFor(c: C) {
  if (talkMemo && talkMemo.until > Date.now()) return talkMemo;
  const data = await loadTalkData(c);
  if (!data) return talkMemo;
  try {
    const talks = JSON.parse(data.body) as HalfnarpTalk[];
    talkMemo = {
      talks,
      ids: new Set(talks.map((t) => String(t.event_id))),
      // Straight from halfnarp = no `kind`; merged-in events (even curated-kind ones) aren't halfnarp's.
      curated: new Set(talks.filter((t) => t.kind === undefined).map((t) => String(t.event_id))),
      hub: data.hub,
      until: Date.now() + TALKS_TTL_SECONDS * 1000,
    };
    return talkMemo;
  } catch {
    return talkMemo;
  }
}

export async function loadTalks(c: C): Promise<HalfnarpTalk[] | null> {
  return (await talkMemoFor(c))?.talks ?? null;
}

/** Only the ids halfnarp knows (curated talks); it has no use for assembly events or SOS. Unchanged if the list is down. */
async function halfnarpIds(c: C, ids: TalkId[]): Promise<TalkId[]> {
  const curated = (await talkMemoFor(c))?.curated;
  return curated ? ids.filter((id) => curated.has(String(id))) : ids;
}

/**
 * IDs of the talks that exist this year, to drop unknown ones on save. Null (keep everything) if the list can't
 * be loaded, or if it lacks the hub's events (no token, hub down): picked assembly events and self-organized
 * sessions would otherwise look unknown and be deleted.
 */
async function knownTalkIds(c: C): Promise<Set<string> | null> {
  const memo = await talkMemoFor(c);
  return memo?.hub ? memo.ids : null;
}

halfnarp.get("/", async (c) => {
  const body = await loadTalkList(c);
  if (!body) return c.json({ error: "The talk list is unavailable right now." }, 502);
  // Browsers may keep it briefly; it's public CCC data.
  return new Response(body, {
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": `private, max-age=${TALKS_TTL_SECONDS}` },
  });
});

// ---------------------------------------------------------------- me (/api/me)

export const me = new Hono<AppEnv>();

me.get("/", async (c) => {
  const user = c.get("user")!;
  const row = await c.env.DB.prepare(
    "SELECT talk_ids, favourites, updated_at, share_hash, upstream_hash, share_with_team, preferences, paywall FROM users WHERE id = ?",
  )
    .bind(user.id)
    .first<{
      talk_ids: string;
      favourites: string;
      updated_at: string;
      share_hash: string | null;
      upstream_hash: string | null;
      share_with_team: number;
      preferences: string;
      paywall: number;
    }>();
  if (!row) return c.json({ error: "not found" }, 404);
  // Members without a share id yet (new, or reset by the hardening migration) get one on first load.
  let shareId = row.share_hash;
  if (!shareId) {
    shareId = await shareHash(c.env.SESSION_SECRET, user.login_key);
    await c.env.DB.prepare("UPDATE users SET share_hash = ? WHERE id = ?").bind(shareId, user.id).run();
  }
  return c.json<Me>({
    id: user.id,
    name: user.name,
    login_code: await loginCode(c.env.SESSION_SECRET, user.login_key),
    share_hash: shareId,
    halfnarp_hash: row.upstream_hash,
    share_with_team: row.share_with_team === 1,
    settings: await getSettings(c.env),
    talk_ids: JSON.parse(row.talk_ids),
    favourite_ids: parseFavourites(row.favourites),
    updated_at: row.updated_at,
    preferences: parsePreferences(row.preferences),
    paywall: row.paywall === 1,
  });
});

/** A stored favourites array; anything unreadable reads as "nothing starred". */
function parseFavourites(raw: string | null): TalkId[] {
  try {
    return (JSON.parse(raw ?? "[]") as TalkId[]) ?? [];
  } catch {
    return [];
  }
}

function parsePreferences(raw: string | null): ReturnType<typeof cleanPreferences> {
  try {
    return cleanPreferences(JSON.parse(raw ?? "{}"));
  } catch {
    return {};
  }
}

/** PATCH /api/me/preferences {key: boolean, ...}: merge into my view settings. Unknown keys are ignored. */
me.patch("/preferences", writeLimit, async (c) => {
  const user = c.get("user")!;
  const patch = cleanPreferences(await readJson(c));
  if (Object.keys(patch).length === 0) return c.json({ error: "No known preferences in the request." }, 400);
  // json_patch merges in SQL, so two quick changes from different tabs can't overwrite each other.
  const row = await c.env.DB.prepare("UPDATE users SET preferences = json_patch(preferences, ?) WHERE id = ? RETURNING preferences")
    .bind(JSON.stringify(patch), user.id)
    .first<{ preferences: string }>();
  if (!row) return c.json({ error: "not found" }, 404);
  return c.json(parsePreferences(row.preferences));
});

/** PUT {talk_ids, favourite_ids?}: replace my whole selection (same semantics as the original halfnarp PUT). */
me.put("/", writeLimit, async (c) => {
  const body = await readJson(c);
  const parsed = parseTalkIds(body?.talk_ids);
  if (!parsed) return c.json({ error: `talk_ids must be an array of at most ${MAX_TALKS} talk ids` }, 400);
  // Optional: the starred subset. Omitted (older clients, a plain halfnarp-style PUT) keeps the stars of
  // the talks that stay picked; sent, it replaces them (still filtered to the picks below).
  const favouriteIds = body?.favourite_ids === undefined ? undefined : parseTalkIds(body.favourite_ids);
  if (body?.favourite_ids !== undefined && !favouriteIds) {
    return c.json({ error: `favourite_ids must be an array of at most ${MAX_TALKS} talk ids` }, 400);
  }
  const saved = await savePicks(c, c.get("user")!.id, parsed, favouriteIds ?? undefined);
  if (!saved) return c.json({ error: "not found" }, 404);
  return c.json(saved);
});

/**
 * Replace a member's picks (web app and /api/v1). Unknown ids (typos, withdrawn talks, junk) are dropped,
 * not stored. Favourites are kept a subset of the picks: unpicking a talk also clears its star.
 * Returns null if the member doesn't exist.
 */
export async function savePicks(
  c: C,
  userId: string,
  parsed: TalkId[],
  favouriteIds?: TalkId[],
): Promise<{ updated_at: string; talk_ids: TalkId[]; favourite_ids: TalkId[] } | null> {
  const known = await knownTalkIds(c);
  const talkIds = known ? parsed.filter((id) => known.has(String(id))) : parsed;
  const current = favouriteIds ?? (await readFavourites(c, userId));
  if (current === null) return null;
  const favourite_ids = favouriteSubset(talkIds, current);

  // History for Admin -> Stats: one row per member per day (upsert), so a save writes at most 2 rows.
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: c.env.TIMEZONE ?? "Europe/Berlin" }).format(new Date());
  const [update] = await c.env.DB.batch([
    c.env.DB.prepare(
      `UPDATE users SET talk_ids = ?, favourites = ?, updated_at = ${NOW_SQL} WHERE id = ? RETURNING upstream_update_url, updated_at`,
    ).bind(JSON.stringify(talkIds), JSON.stringify(favourite_ids), userId),
    c.env.DB.prepare(
      `INSERT INTO pick_daily (user_id, day, picks) VALUES (?, ?, ?)
       ON CONFLICT (user_id, day) DO UPDATE SET picks = excluded.picks`,
    ).bind(userId, day, talkIds.length),
  ]);
  const row = update.results[0] as { upstream_update_url: string | null; updated_at: string } | undefined;
  if (!row) return null;

  c.executionCtx.waitUntil(halfnarpIds(c, talkIds).then((ids) => syncUpstream(c.env, userId, row.upstream_update_url, ids)));
  return { updated_at: row.updated_at, talk_ids: talkIds, favourite_ids };
}

/** A member's stored favourites; null if there is no such member. */
async function readFavourites(c: C, userId: string): Promise<TalkId[] | null> {
  const row = await c.env.DB.prepare("SELECT favourites FROM users WHERE id = ?")
    .bind(userId)
    .first<{ favourites: string }>();
  return row ? parseFavourites(row.favourites) : null;
}

/** PATCH /api/me {share_with_team}: show or hide my picks in the Team view. */
me.patch("/", writeLimit, async (c) => {
  const user = c.get("user")!;
  const body = await readJson(c);
  if (typeof body?.share_with_team !== "boolean") return c.json({ error: "share_with_team must be a boolean" }, 400);
  if (!(await getSettings(c.env)).teamVisibilityToggle) {
    return c.json({ error: "Only the admin can change this right now." }, 403);
  }
  await c.env.DB.prepare("UPDATE users SET share_with_team = ? WHERE id = ?")
    .bind(body.share_with_team ? 1 : 0, user.id)
    .run();
  return c.json({ share_with_team: body.share_with_team });
});

/** POST /api/me/halfnarp: create (or refresh) my link on the official halfnarp. */
me.post("/halfnarp", writeLimit, async (c) => {
  if (!(await getSettings(c.env)).halfnarpLink) return c.json({ error: "halfnarp links are turned off." }, 404);
  const user = c.get("user")!;
  const row = await c.env.DB.prepare("SELECT talk_ids, upstream_update_url FROM users WHERE id = ?")
    .bind(user.id)
    .first<{ talk_ids: string; upstream_update_url: string | null }>();
  if (!row) return c.json({ error: "not found" }, 404);
  try {
    const hash = await pushUpstream(c.env, user.id, row.upstream_update_url, await halfnarpIds(c, JSON.parse(row.talk_ids)));
    return c.json({ halfnarp_hash: hash });
  } catch (err) {
    return c.json({ error: `Couldn't reach the official halfnarp (${err instanceof Error ? err.message : err}).` }, 502);
  }
});

// ---------------------------------------------------------------- sharing

/** GET /api/share/{hash}: someone's picks for /share/<hash>. Public, like halfnarp's /public/<hash>. */
export const share = new Hono<AppEnv>();

share.get("/:hash", async (c) => {
  const hash = c.req.param("hash").toLowerCase();
  if (!HASH_RE.test(hash)) return c.json({ error: "not found" }, 404);
  const row = await c.env.DB.prepare(
    "SELECT name, talk_ids FROM users WHERE share_hash = ? AND event_id = ? AND revoked_at IS NULL",
  )
    .bind(hash, c.env.EVENT_ID)
    .first<{ name: string; talk_ids: string }>();
  if (!row) return c.json({ error: "This share link doesn't exist (anymore)." }, 404);
  return c.json<SharedSelection>({ name: row.name, talk_ids: JSON.parse(row.talk_ids) });
});

/** GET /api/halfnarp/{hash}: picks behind an official halfnarp share link (for importing). */
export const halfnarpImport = new Hono<AppEnv>();

halfnarpImport.get("/:hash", writeLimit, async (c) => {
  const hash = c.req.param("hash").toLowerCase();
  if (!HASH_RE.test(hash)) return c.json({ error: "That isn't a halfnarp share hash." }, 400);
  const res = await fetch(`${c.env.HALFNARP_UPSTREAM.replace(/\/$/, "")}/public/${hash}`, {
    headers: { accept: "application/json" },
  });
  if (res.status === 404) return c.json({ error: "halfnarp doesn't know that selection." }, 404);
  if (!res.ok) return c.json({ error: `halfnarp answered ${res.status}` }, 502);
  const data = (await res.json()) as { talk_ids?: TalkId[] };
  return c.json({ talk_ids: parseTalkIds(data.talk_ids ?? []) ?? [] });
});

// ---------------------------------------------------------------- team (/api/team)

/** Everyone is one team: all active members with at least one pick who share them with the team. */
export const team = new Hono<AppEnv>();

team.get("/", async (c) => c.json<TeamPerson[]>(await teamPicks(c, c.get("user")?.id ?? null)));

/** Members who share their picks with the team and have at least one. */
export async function teamPicks(c: C, myId: string | null): Promise<TeamPerson[]> {
  const { results } = await c.env.DB.prepare(
    `SELECT id, name, talk_ids FROM users
      WHERE event_id = ? AND revoked_at IS NULL AND share_with_team = 1 AND json_array_length(talk_ids) > 0
      ORDER BY name COLLATE NOCASE`,
  )
    .bind(c.env.EVENT_ID)
    .all<{ id: string; name: string; talk_ids: string }>();
  return results.map((r) => ({ id: r.id, name: r.name, talk_ids: JSON.parse(r.talk_ids), is_me: r.id === myId }));
}

// ---------------------------------------------------------------- live calendar (/api/calendar)

/**
 * GET /api/calendar/{share hash}.ics: a member's picks as a subscribable calendar feed, rebuilt on every
 * fetch so calendar apps pick up new picks and Fahrplan changes. Uses the share id, so it reveals nothing
 * the share link doesn't already; a new login code gives a new URL.
 */
export const calendar = new Hono<AppEnv>();

calendar.get("/:file", async (c) => {
  const hash = c.req.param("file").toLowerCase().replace(/\.ics$/, "");
  if (!HASH_RE.test(hash)) return c.text("not found", 404);
  const row = await c.env.DB.prepare(
    "SELECT id, talk_ids FROM users WHERE share_hash = ? AND event_id = ? AND revoked_at IS NULL",
  )
    .bind(hash, c.env.EVENT_ID)
    .first<{ id: string; talk_ids: string }>();
  if (!row) return c.text("This calendar doesn't exist (anymore).", 404);
  const list = await loadTalkList(c);
  // An error keeps the copy calendar apps already have, instead of emptying it.
  if (!list) return c.text("The talk list is unavailable right now.", 502);

  const picked = new Set((JSON.parse(row.talk_ids) as TalkId[]).map(String));
  const events = eventsFromHalfnarp(JSON.parse(list) as HalfnarpTalk[], picked, c.env.ROOMS ?? {});
  const ics = buildCalendar(events, { name: `${c.env.EVENT_NAME} · CCC Planner`, uidPrefix: row.id, eventId: c.env.EVENT_ID, refreshMinutes: 60 });
  return c.body(ics, 200, {
    "content-type": "text/calendar; charset=utf-8",
    "content-disposition": `inline; filename="${c.env.EVENT_NAME.replace(/[^\w.-]/g, "_")}.ics"`,
    "cache-control": "private, max-age=300",
  });
});
