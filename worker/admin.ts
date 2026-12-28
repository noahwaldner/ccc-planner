import { Hono } from "hono";
import { LOGIN_KEY_LENGTH, randomCode, USER_ID_LENGTH } from "../shared/codes";
import type { AdminMember, AdminOverview, AdminStats, AppSettings } from "../shared/types";
import { loginCode, shareHash } from "./auth";
import { type AppEnv, type C, NOW_SQL, parseLabel, readJson } from "./env";
import { forgetUserKey } from "./session";
import { DEFAULT_SETTINGS, getSettings, saveSettings } from "./settings";

export const admin = new Hono<AppEnv>();

function isNameTaken(err: unknown): boolean {
  return err instanceof Error && /UNIQUE constraint failed|users_event_name/i.test(err.message);
}

const nameTaken = (c: C, name: string) =>
  c.json({ error: `"${name}" is already taken. Add an initial or nickname, e.g. "${name} K."` }, 409);

admin.get("/overview", async (c) => {
  const ev = c.env.EVENT_ID;
  const [counts, top] = await c.env.DB.batch([
    c.env.DB.prepare(
      `SELECT COUNT(*) AS members,
              COALESCE(SUM(revoked_at IS NULL), 0) AS active,
              COALESCE(SUM(json_array_length(talk_ids)), 0) AS votes
         FROM users WHERE event_id = ?`,
    ).bind(ev),
    c.env.DB.prepare(
      `SELECT CAST(j.value AS TEXT) AS talk_id, COUNT(*) AS votes
         FROM users u, json_each(u.talk_ids) j
        WHERE u.event_id = ? AND u.revoked_at IS NULL
        GROUP BY j.value ORDER BY votes DESC`,
    ).bind(ev),
  ]);
  return c.json<AdminOverview>({
    counts: counts.results[0] as AdminOverview["counts"],
    topTalks: top.results as AdminOverview["topTalks"],
  });
});

/** Votes, one row per (member, talk). Member ids instead of names, good input for clash analysis. */
admin.get("/export.csv", async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT u.id AS member, CAST(j.value AS TEXT) AS talk_id
       FROM users u, json_each(u.talk_ids) j
      WHERE u.event_id = ? AND u.revoked_at IS NULL ORDER BY member`,
  )
    .bind(c.env.EVENT_ID)
    .all<{ member: string; talk_id: string }>();
  const csv = ["member,talk_id", ...results.map((r) => `${r.member},${JSON.stringify(r.talk_id)}`)].join("\n");
  return c.body(csv, 200, {
    "content-type": "text/csv; charset=utf-8",
    "content-disposition": `attachment; filename="${c.env.EVENT_ID}-ccc-planner-votes.csv"`,
  });
});

// ---------------------------------------------------------------- stats

admin.get("/stats", async (c) => {
  const ev = c.env.EVENT_ID;
  const [users, daily] = await c.env.DB.batch([
    c.env.DB.prepare(
      `SELECT name, json_array_length(talk_ids) AS picks, share_with_team, revoked_at, last_login_at
         FROM users WHERE event_id = ?`,
    ).bind(ev),
    c.env.DB.prepare(
      `SELECT d.user_id, d.day, d.picks FROM pick_daily d JOIN users u ON u.id = d.user_id
        WHERE u.event_id = ? ORDER BY d.day`,
    ).bind(ev),
  ]);
  type U = { name: string; picks: number; share_with_team: number; revoked_at: string | null; last_login_at: string | null };
  const userRows = users.results as U[];
  const dailyRows = daily.results as { user_id: string; day: string; picks: number }[];

  const today = new Intl.DateTimeFormat("en-CA", { timeZone: c.env.TIMEZONE ?? "Europe/Berlin" }).format(new Date());
  const timeline: AdminStats["timeline"] = [];
  if (dailyRows.length) {
    // Each member's count carries forward until their next recorded day.
    const current = new Map<string, number>();
    let i = 0;
    for (let d = new Date(`${dailyRows[0].day}T12:00:00Z`); ; d.setUTCDate(d.getUTCDate() + 1)) {
      const day = d.toISOString().slice(0, 10);
      while (i < dailyRows.length && dailyRows[i].day <= day) {
        current.set(dailyRows[i].user_id, dailyRows[i].picks);
        i++;
      }
      const counts = [...current.values()];
      timeline.push({
        date: day,
        picks: counts.reduce((sum, n) => sum + n, 0),
        membersWithPicks: counts.filter((n) => n > 0).length,
      });
      if (day >= today || timeline.length > 1000) break;
    }
  }

  return c.json<AdminStats>({
    kpis: {
      members: userRows.length,
      loggedIn: userRows.filter((u) => u.last_login_at).length,
      withPicks: userRows.filter((u) => u.picks > 0).length,
      picks: userRows.reduce((sum, u) => sum + u.picks, 0),
    },
    timeline,
    perMember: userRows
      .map((u) => ({ name: u.name, picks: u.picks, hidden: u.share_with_team === 0, blocked: u.revoked_at !== null }))
      .sort((a, b) => b.picks - a.picks || a.name.localeCompare(b.name)),
  });
});

// ---------------------------------------------------------------- settings

admin.get("/settings", async (c) => c.json<AppSettings>(await getSettings(c.env)));

/** PATCH {teamVisibilityToggle?, halfnarpLink?} */
admin.patch("/settings", async (c) => {
  const body = await readJson(c);
  const patch: Partial<AppSettings> = {};
  for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof AppSettings)[]) {
    if (body?.[key] === undefined) continue;
    if (typeof body[key] !== "boolean") return c.json({ error: `${key} must be a boolean` }, 400);
    patch[key] = body[key] as boolean;
  }
  return c.json<AppSettings>(await saveSettings(c.env, patch));
});

// ---------------------------------------------------------------- members

admin.get("/members", async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT id, name, login_key, json_array_length(talk_ids) AS picks, revoked_at, share_with_team, paywall, last_login_at, created_at, updated_at
       FROM users WHERE event_id = ? ORDER BY name COLLATE NOCASE`,
  )
    .bind(c.env.EVENT_ID)
    .all<Omit<AdminMember, "login_code" | "share_with_team" | "paywall"> & { login_key: string; share_with_team: number; paywall: number }>();
  const members = await Promise.all(
    results.map(async ({ login_key, share_with_team, paywall, ...m }) => ({
      ...m,
      share_with_team: share_with_team === 1,
      paywall: paywall === 1,
      login_code: await loginCode(c.env.SESSION_SECRET, login_key),
    })),
  );
  return c.json<AdminMember[]>(members);
});

/** POST {name}: add a member. Returns their login code. */
admin.post("/members", async (c) => {
  const body = await readJson(c);
  const name = parseLabel(body?.name);
  if (!name) return c.json({ error: "name is required" }, 400);
  const id = randomCode(USER_ID_LENGTH);
  const key = randomCode(LOGIN_KEY_LENGTH);
  try {
    await c.env.DB.prepare("INSERT INTO users (id, event_id, name, login_key, share_hash) VALUES (?, ?, ?, ?, ?)")
      .bind(id, c.env.EVENT_ID, name, key, await shareHash(c.env.SESSION_SECRET, key))
      .run();
  } catch (err) {
    if (isNameTaken(err)) return nameTaken(c, name);
    throw err;
  }
  return c.json({ id, name, login_code: await loginCode(c.env.SESSION_SECRET, key) }, 201);
});

async function keyOf(c: C, id: string): Promise<string | null> {
  const row = await c.env.DB.prepare("SELECT login_key FROM users WHERE id = ? AND event_id = ?")
    .bind(id, c.env.EVENT_ID)
    .first<{ login_key: string }>();
  return row?.login_key ?? null;
}

/** PATCH {name?, revoked?, share_with_team?, paywall?}: rename, block/unblock, show/hide in the Team view, paywall on/off. */
admin.patch("/members/:id", async (c) => {
  const id = c.req.param("id");
  const key = await keyOf(c, id);
  if (!key) return c.json({ error: "not found" }, 404);
  const body = await readJson(c);
  if (body?.paywall !== undefined && typeof body.paywall !== "boolean") {
    return c.json({ error: "paywall must be a boolean" }, 400);
  }

  if (body?.name !== undefined) {
    const name = parseLabel(body.name);
    if (!name) return c.json({ error: "name cannot be empty" }, 400);
    try {
      await c.env.DB.prepare("UPDATE users SET name = ? WHERE id = ?").bind(name, id).run();
    } catch (err) {
      if (isNameTaken(err)) return nameTaken(c, name);
      throw err;
    }
  }
  if (typeof body?.share_with_team === "boolean") {
    await c.env.DB.prepare("UPDATE users SET share_with_team = ? WHERE id = ?")
      .bind(body.share_with_team ? 1 : 0, id)
      .run();
  }
  if (typeof body?.paywall === "boolean") {
    await c.env.DB.prepare("UPDATE users SET paywall = ? WHERE id = ?")
      .bind(body.paywall ? 1 : 0, id)
      .run();
  }
  if (typeof body?.revoked === "boolean") {
    await c.env.DB.prepare(`UPDATE users SET revoked_at = ${body.revoked ? NOW_SQL : "NULL"} WHERE id = ?`)
      .bind(id)
      .run();
  }
  forgetUserKey(key);
  return c.body(null, 204);
});

/** POST /members/:id/new-code: the old code (and every device logged in with it) stops working. */
admin.post("/members/:id/new-code", async (c) => {
  const id = c.req.param("id");
  const oldKey = await keyOf(c, id);
  if (!oldKey) return c.json({ error: "not found" }, 404);
  const key = randomCode(LOGIN_KEY_LENGTH);
  // New code = new share link too (like halfnarp, where the public hash is derived from the secret uid).
  await c.env.DB.prepare("UPDATE users SET login_key = ?, share_hash = ? WHERE id = ?")
    .bind(key, await shareHash(c.env.SESSION_SECRET, key), id)
    .run();
  forgetUserKey(oldKey);
  return c.json({ login_code: await loginCode(c.env.SESSION_SECRET, key) });
});

admin.delete("/members/:id", async (c) => {
  const id = c.req.param("id");
  const key = await keyOf(c, id);
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM users WHERE id = ? AND event_id = ?").bind(id, c.env.EVENT_ID),
    // Their history goes with them.
    c.env.DB.prepare("DELETE FROM pick_daily WHERE user_id = ?").bind(id),
  ]);
  if (key) forgetUserKey(key);
  return c.body(null, 204);
});
