import { Hono, type MiddlewareHandler } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { SessionResponse } from "../shared/types";
import {
  ADMIN_COOKIE,
  ADMIN_TTL_HOURS,
  adminToken,
  safeEqualSecret,
  SESSION_COOKIE,
  SESSION_TTL_DAYS,
  sessionToken,
  verifyAdminToken,
  verifyLoginCode,
  verifySessionToken,
} from "./auth";
import { type AppEnv, type C, clientIp, NOW_SQL, readJson, type SessionUser } from "./env";
import { bumpAdminEpoch, getAdminEpoch } from "./settings";

const cookieOpts = { httpOnly: true, secure: true, sameSite: "Lax", path: "/" } as const;

// ---------------------------------------------------------------- middleware

/** Per-IP (IPv6: per /64) rate limit. Runs before anything touches D1. */
export function rateLimit(which: "API_LIMITER" | "AUTH_LIMITER"): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    if (!(await allow(c, which, clientIp(c)))) return tooMany(c);
    await next();
  };
}

/** Per-member write limit (saves, sharing changes, imports). Use after requireUser. */
export const writeLimit: MiddlewareHandler<AppEnv> = async (c, next) => {
  const user = c.get("user");
  if (user && !(await allow(c, "WRITE_LIMITER", user.id))) return tooMany(c);
  await next();
};

async function allow(c: C, which: "API_LIMITER" | "AUTH_LIMITER" | "WRITE_LIMITER" | "ADMIN_LIMITER", key: string) {
  const limiter = c.env[which];
  if (!limiter) return true;
  return (await limiter.limit({ key: `${which}:${key}` })).success;
}

const tooMany = (c: C) => c.json({ error: "Too many requests, slow down." }, 429);

export async function isAdmin(c: C): Promise<boolean> {
  const token = getCookie(c, ADMIN_COOKIE);
  if (!token || !c.env.ADMIN_PASSWORD || !c.env.SESSION_SECRET) return false;
  return verifyAdminToken(c.env.SESSION_SECRET, c.env.ADMIN_PASSWORD, await getAdminEpoch(c.env), token);
}

/**
 * Login key -> member, cached per isolate so a busy member doesn't cost a D1 read on every
 * request. Blocking a member or issuing a new code takes effect within CACHE_MS.
 */
const CACHE_MS = 60_000;
const userCache = new Map<string, { user: SessionUser | null; until: number }>();

async function userForKey(c: C, key: string): Promise<SessionUser | null> {
  const hit = userCache.get(key);
  if (hit && hit.until > Date.now()) return hit.user;
  const user = await c.env.DB.prepare(
    "SELECT id, name, login_key, session_version FROM users WHERE login_key = ? AND event_id = ? AND revoked_at IS NULL",
  )
    .bind(key, c.env.EVENT_ID)
    .first<SessionUser>();
  userCache.set(key, { user, until: Date.now() + CACHE_MS });
  return user;
}

/** Drop cached lookups after an admin change (block, new code, rename, delete). */
export function forgetUserKey(key: string) {
  userCache.delete(key);
}

async function sessionUser(c: C): Promise<SessionUser | null> {
  const token = getCookie(c, SESSION_COOKIE);
  if (!token || !c.env.SESSION_SECRET) return null;
  const session = await verifySessionToken(c.env.SESSION_SECRET, token);
  if (!session) return null;
  const user = await userForKey(c, session.key);
  // "Log out on all devices" bumps the version; older cookies stop working.
  return user && user.session_version === session.version ? user : null;
}

/** Members, and the admin (who can look at the team without being a member). */
export const requireMember: MiddlewareHandler<AppEnv> = async (c, next) => {
  const user = await sessionUser(c);
  if (!user && !(await isAdmin(c))) return c.json({ error: "login required" }, 401);
  c.set("user", user);
  await next();
};

/** Routes that act on "my" data need an actual member. */
export const requireUser: MiddlewareHandler<AppEnv> = async (c, next) => {
  const user = await sessionUser(c);
  if (!user) {
    const admin = await isAdmin(c);
    return c.json({ error: admin ? "Add yourself as a member in Admin to pick talks." : "login required" }, admin ? 403 : 401);
  }
  c.set("user", user);
  await next();
};

const bearerRequired = (c: C, message: string) =>
  c.json({ error: message }, 401, { "www-authenticate": 'Bearer realm="ccc-planner"' });

/**
 * Public API (/api/v1): `Authorization: Bearer <login code>` (dashes optional). Same code as in the app,
 * so a new code from the admin also cuts off scripts and agents. With `optional`, requests without the
 * header pass through anonymously (public data); a header that is present but wrong is always rejected.
 */
export function bearerLoginCode({ optional = false } = {}): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const header = c.req.header("authorization");
    if (!header) {
      if (optional) return next();
      return bearerRequired(c, "Login code required: send `Authorization: Bearer XXXX-XXXX-XXXX-XXXX`.");
    }
    const code = header.match(/^Bearer\s+(\S+)$/i)?.[1] ?? "";
    // Checksum first: typos and guessed codes never reach D1. Failed attempts count against the login limit.
    const key = await verifyLoginCode(c.env.SESSION_SECRET, code);
    if (!key) {
      if (!(await allow(c, "AUTH_LIMITER", clientIp(c)))) return tooMany(c);
      return bearerRequired(c, "That login code isn't valid.");
    }
    const user = await userForKey(c, key);
    if (!user) return bearerRequired(c, "This login code no longer works. Ask the admin for a new one.");
    // Per member too, so one runaway script can't starve others behind the same IP.
    if (!(await allow(c, "API_LIMITER", `member:${user.id}`))) return tooMany(c);
    c.set("user", user);
    await next();
  };
}

export const requireAdmin: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (!(await isAdmin(c))) return c.json({ error: "admin login required" }, 401);
  await next();
};

// ---------------------------------------------------------------- routes

export const session = new Hono<AppEnv>();

session.get("/", async (c) => {
  const [user, admin] = await Promise.all([sessionUser(c), isAdmin(c)]);
  return c.json<SessionResponse>({ member: user !== null, admin, name: user?.name ?? null });
});

/** POST /api/session/login {code}: log in with a login code (works on any number of devices). */
session.post("/login", rateLimit("AUTH_LIMITER"), async (c) => {
  const body = await readJson(c);
  // Checksum first: typos and guessed codes never reach the database.
  const key = await verifyLoginCode(c.env.SESSION_SECRET, typeof body?.code === "string" ? body.code : "");
  if (!key) return c.json({ error: "That login code isn't valid. Check for typos." }, 403);

  forgetUserKey(key);
  const user = await userForKey(c, key);
  if (!user) return c.json({ error: "This login code no longer works. Ask the admin for a new one." }, 403);

  c.executionCtx.waitUntil(
    c.env.DB.prepare(`UPDATE users SET last_login_at = ${NOW_SQL} WHERE id = ?`).bind(user.id).run(),
  );
  setCookie(c, SESSION_COOKIE, await sessionToken(c.env.SESSION_SECRET, key, user.session_version), {
    ...cookieOpts,
    maxAge: SESSION_TTL_DAYS * 86400,
  });
  return c.json({ ok: true, name: user.name });
});

session.post("/logout", (c) => {
  deleteCookie(c, SESSION_COOKIE, cookieOpts);
  return c.body(null, 204);
});

/** POST /api/session/logout-all: end this member's sessions on every device (a lost phone, a shared laptop). */
session.post("/logout-all", async (c) => {
  const user = await sessionUser(c);
  if (!user) return c.json({ error: "login required" }, 401);
  await c.env.DB.prepare("UPDATE users SET session_version = session_version + 1 WHERE id = ?").bind(user.id).run();
  forgetUserKey(user.login_key);
  deleteCookie(c, SESSION_COOKIE, cookieOpts);
  return c.body(null, 204);
});

/** POST /api/session/admin {password} */
session.post("/admin", rateLimit("AUTH_LIMITER"), async (c) => {
  if (!c.env.ADMIN_PASSWORD || c.env.ADMIN_PASSWORD.length < 20) {
    return c.json({ error: "ADMIN_PASSWORD is not set or too short (min. 20 characters)." }, 503);
  }
  // One global budget for all admin attempts: rotating IPs doesn't buy more guesses.
  if (!(await allow(c, "ADMIN_LIMITER", "global"))) return tooMany(c);
  const body = await readJson(c);
  const password = typeof body?.password === "string" ? body.password : "";
  if (!(await safeEqualSecret(password, c.env.ADMIN_PASSWORD))) return c.json({ error: "Wrong password." }, 403);
  setCookie(c, ADMIN_COOKIE, await adminToken(c.env.SESSION_SECRET, c.env.ADMIN_PASSWORD, await getAdminEpoch(c.env)), {
    ...cookieOpts,
    sameSite: "Strict",
    maxAge: ADMIN_TTL_HOURS * 3600,
  });
  return c.json({ ok: true });
});

/** Signing out of admin ends every admin session, on all devices. */
session.post("/admin/logout", async (c) => {
  if (await isAdmin(c)) await bumpAdminEpoch(c.env);
  deleteCookie(c, ADMIN_COOKIE, { ...cookieOpts, sameSite: "Strict" });
  return c.body(null, 204);
});
