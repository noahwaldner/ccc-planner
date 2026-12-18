import { Hono } from "hono";
import { byStart, filterTalks, findConflicts, findFreeSlots, toApiTalks, type TimedTalk } from "../shared/api-schedule";
import type { ApiConflict, ApiFreeSlot, ApiTalk, TalkId } from "../shared/types";
import { type AppEnv, type C, readJson } from "./env";
import { loadTalks, MAX_TALKS, parseTalkIds, savePicks, teamPicks } from "./halfnarp";
import { openApiSpec } from "./openapi";
import { bearerLoginCode, writeLimit } from "./session";

/**
 * Public REST API for scripts and AI agents. Docs: /api/v1/openapi.json and /llms.txt.
 * Talks are public; everything about "me" and the team needs `Authorization: Bearer <login code>`.
 */
export const v1 = new Hono<AppEnv>();

const NOT_SCHEDULED_NOTE = "The Fahrplan isn't published yet, so talks have no times and nothing can overlap.";

v1.get("/", (c) =>
  c.json({
    name: `CCC Planner API (${c.env.EVENT_NAME})`,
    docs: "/api/v1/openapi.json",
    guide: "/llms.txt",
    auth: "Authorization: Bearer <your login code> (the XXXX-XXXX-XXXX-XXXX code from the app)",
  }),
);

v1.get("/openapi.json", (c) =>
  c.json(openApiSpec(new URL(c.req.url).origin, c.env.EVENT_NAME), 200, { "cache-control": "public, max-age=300" }),
);

const ctxOf = (c: C) => ({ timezone: c.env.TIMEZONE ?? "Europe/Berlin", tracks: c.env.TRACKS ?? {}, rooms: c.env.ROOMS ?? {} });

/** Talk list as API talks; `picked` is filled in when a member is known. */
async function talksFor(c: C, picked?: Set<string>): Promise<TimedTalk[] | null> {
  const raw = await loadTalks(c);
  return raw ? toApiTalks(raw, ctxOf(c), picked) : null;
}

async function myPicks(c: C): Promise<{ ids: TalkId[]; set: Set<string>; favourite_ids: TalkId[]; updated_at: string } | null> {
  const row = await c.env.DB.prepare("SELECT talk_ids, favourites, updated_at FROM users WHERE id = ?")
    .bind(c.get("user")!.id)
    .first<{ talk_ids: string; favourites: string; updated_at: string }>();
  if (!row) return null;
  const ids = JSON.parse(row.talk_ids) as TalkId[];
  return { ids, set: new Set(ids.map(String)), favourite_ids: JSON.parse(row.favourites ?? "[]") as TalkId[], updated_at: row.updated_at };
}

const unavailable = (c: C) => c.json({ error: "The talk list is unavailable right now." }, 502);
const bool = (v: string | undefined) => (v === undefined ? undefined : v === "1" || v === "true");
const brief = (c: C, talks: TimedTalk[]): ApiTalk[] =>
  bool(c.req.query("brief")) ? talks.map(({ talk: { abstract: _, ...rest } }) => rest) : talks.map((t) => t.talk);

// ---------------------------------------------------------------- talks (public; login code optional)

v1.use("/talks", bearerLoginCode({ optional: true }));
v1.use("/talks/*", bearerLoginCode({ optional: true }));

v1.get("/talks", async (c) => {
  const picks = c.get("user") ? await myPicks(c) : null;
  const all = await talksFor(c, picks?.set);
  if (!all) return unavailable(c);
  const picked = bool(c.req.query("picked"));
  if (picked !== undefined && !picks) return c.json({ error: "?picked needs your login code." }, 401);
  const talks = filterTalks(all, {
    q: c.req.query("q"),
    track: c.req.query("track"),
    day: c.req.query("day"),
    language: c.req.query("language"),
    picked,
    scheduled: bool(c.req.query("scheduled")),
    kind: c.req.query("kind"),
  }).sort(byStart);
  return c.json({ count: talks.length, talks: brief(c, talks) });
});

v1.get("/talks/:id", async (c) => {
  const picks = c.get("user") ? await myPicks(c) : null;
  const all = await talksFor(c, picks?.set);
  if (!all) return unavailable(c);
  const found = all.find((t) => t.key === c.req.param("id"));
  return found ? c.json<ApiTalk>(found.talk) : c.json({ error: "No talk with that id." }, 404);
});

// ---------------------------------------------------------------- me + team (login code required)

v1.use("/me", bearerLoginCode());
v1.use("/me/*", bearerLoginCode());
v1.use("/team", bearerLoginCode());

v1.get("/me", async (c) => {
  const picks = await myPicks(c);
  if (!picks) return c.json({ error: "not found" }, 404);
  const user = c.get("user")!;
  return c.json({
    id: user.id,
    name: user.name,
    picks: picks.ids.length,
    favourites: picks.favourite_ids.length,
    updated_at: picks.updated_at,
  });
});

v1.get("/me/picks", async (c) => {
  const picks = await myPicks(c);
  const all = await talksFor(c, picks?.set);
  if (!picks) return c.json({ error: "not found" }, 404);
  if (!all) return unavailable(c);
  const mine = all.filter((t) => picks.set.has(t.key)).sort(byStart);
  return c.json({ count: mine.length, updated_at: picks.updated_at, favourite_ids: picks.favourite_ids, talks: brief(c, mine) });
});

/** PUT {talk_ids, favourite_ids?}: replace all my picks (and optionally which of them are starred). */
v1.put("/me/picks", writeLimit, async (c) => {
  const body = await readJson(c);
  const parsed = parseTalkIds(body?.talk_ids);
  if (!parsed) return c.json({ error: `talk_ids must be an array of at most ${MAX_TALKS} talk ids` }, 400);
  const favourites = body?.favourite_ids === undefined ? undefined : parseTalkIds(body.favourite_ids);
  if (body?.favourite_ids !== undefined && !favourites) {
    return c.json({ error: `favourite_ids must be an array of at most ${MAX_TALKS} talk ids` }, 400);
  }
  const saved = await savePicks(c, c.get("user")!.id, parsed, favourites ?? undefined);
  return saved ? c.json(saved) : c.json({ error: "not found" }, 404);
});

/** POST {add?, remove?}: change some picks. Unknown ids are reported back, not stored. */
v1.post("/me/picks", writeLimit, async (c) => {
  const body = await readJson(c);
  const add = parseTalkIds(body?.add ?? []);
  const remove = parseTalkIds(body?.remove ?? []);
  if (!add || !remove) return c.json({ error: "add and remove must be arrays of talk ids" }, 400);
  if (!add.length && !remove.length) return c.json({ error: "Nothing to change: send add and/or remove." }, 400);
  const picks = await myPicks(c);
  if (!picks) return c.json({ error: "not found" }, 404);

  const removeSet = new Set(remove.map(String));
  const next = picks.ids.filter((id) => !removeSet.has(String(id)));
  const nextSet = new Set(next.map(String));
  for (const id of add) if (!nextSet.has(String(id))) next.push(id);
  if (next.length > MAX_TALKS) return c.json({ error: `At most ${MAX_TALKS} picks.` }, 400);

  const saved = await savePicks(c, c.get("user")!.id, next);
  if (!saved) return c.json({ error: "not found" }, 404);
  const stored = new Set(saved.talk_ids.map(String));
  return c.json({
    ...saved,
    added: add.filter((id) => stored.has(String(id)) && !picks.set.has(String(id))),
    removed: remove.filter((id) => picks.set.has(String(id))),
    unknown: add.filter((id) => !stored.has(String(id))),
  });
});

v1.get("/me/conflicts", async (c) => {
  const picks = await myPicks(c);
  if (!picks) return c.json({ error: "not found" }, 404);
  const [all, team] = await Promise.all([talksFor(c, picks.set), teamPicks(c, c.get("user")!.id)]);
  if (!all) return unavailable(c);
  const mine = all.filter((t) => picks.set.has(t.key));
  const unscheduled = mine.filter((t) => t.startMs === null).map((t) => t.talk.id);
  const conflicts = findConflicts(mine, team, ctxOf(c).timezone);
  const scheduled = all.some((t) => t.startMs !== null);
  return c.json<{ scheduled: boolean; note?: string; conflicts: ApiConflict[]; unscheduled_picks: TalkId[] }>({
    scheduled,
    ...(scheduled ? {} : { note: NOT_SCHEDULED_NOTE }),
    conflicts,
    unscheduled_picks: unscheduled,
  });
});

/** GET ?day=YYYY-MM-DD&min=30: gaps in my schedule and the talks that fit. */
v1.get("/me/free", async (c) => {
  const minRaw = c.req.query("min");
  const minFree = minRaw === undefined ? undefined : Number(minRaw);
  if (minFree !== undefined && !(Number.isInteger(minFree) && minFree > 0 && minFree <= 24 * 60)) {
    return c.json({ error: "min must be minutes between 1 and 1440" }, 400);
  }
  const picks = await myPicks(c);
  if (!picks) return c.json({ error: "not found" }, 404);
  const all = await talksFor(c, picks.set);
  if (!all) return unavailable(c);
  const scheduled = all.some((t) => t.startMs !== null);
  const slots = findFreeSlots(all, picks.set, ctxOf(c).timezone, { day: c.req.query("day"), minFree });
  return c.json<{ scheduled: boolean; note?: string; slots: ApiFreeSlot[] }>({
    scheduled,
    ...(scheduled ? {} : { note: NOT_SCHEDULED_NOTE }),
    slots,
  });
});

/** Everyone who shares their picks with the team (same rules as the Team view). */
v1.get("/team", async (c) => {
  const team = await teamPicks(c, c.get("user")!.id);
  return c.json({ people: team.map(({ name, is_me, talk_ids }) => ({ name, is_me, talk_ids })) });
});

v1.all("*", (c) => c.json({ error: "not found", docs: "/api/v1/openapi.json" }, 404));
