import type { Context } from "hono";
import type { EventConfig } from "../shared/event";
import type { AppConfig } from "../shared/types";

export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  /** Per-IP limiter for all API traffic. */
  API_LIMITER: RateLimit;
  /** Stricter per-IP limiter for login-code and admin-password attempts. */
  AUTH_LIMITER: RateLimit;
  /** Per-member limiter for saves and other writes (bounds D1 writes per member). */
  WRITE_LIMITER: RateLimit;
  /** One global bucket for admin password attempts, whatever IP they come from. */
  ADMIN_LIMITER: RateLimit;
  /** Secret: signs login codes and session cookies. `wrangler secret put SESSION_SECRET` */
  SESSION_SECRET: string;
  /** Secret: password for /admin. `wrangler secret put ADMIN_PASSWORD` */
  ADMIN_PASSWORD: string;
  // ---- From config/event.json, see withEvent(). Not set as environment variables, except HALFNARP_UPSTREAM.
  /** Identifies the conference so preferences/teams from different years don't mix. */
  EVENT_ID: string;
  EVENT_NAME: string;
  /** Original halfnarp endpoint the talk list is pulled from. */
  HALFNARP_UPSTREAM: string;
  /** Hub schedule.json and API base for assembly events and self-organized sessions (optional). */
  SCHEDULE_UPSTREAM?: string;
  HUB_API?: string;
  /**
   * Secret (optional): hub API token, scope `read_public` only. Without it, only the events on assembly
   * stages from schedule.json are added. `wrangler secret put HUB_API_TOKEN`
   */
  HUB_API_TOKEN?: string;
  /** "true" to also POST/PUT every vote to the upstream halfnarp, so it counts for the real Fahrplan. */
  FORWARD_VOTES?: string;
  TRACKS?: AppConfig["tracks"];
  ROOMS?: AppConfig["rooms"];
  TIMEZONE?: string;
}

/** What the platform provides; the event settings are added by withEvent(). */
export type PlatformEnv = Omit<Env, "EVENT_ID" | "EVENT_NAME" | "HALFNARP_UPSTREAM" | "SCHEDULE_UPSTREAM" | "HUB_API" | "FORWARD_VOTES" | "TRACKS" | "ROOMS" | "TIMEZONE"> & {
  /** Optional override, e.g. to load test talks in development. */
  HALFNARP_UPSTREAM?: string;
};

export function withEvent(env: PlatformEnv, event: EventConfig): Env {
  return {
    ...env,
    EVENT_ID: event.eventId,
    EVENT_NAME: event.eventName,
    TIMEZONE: event.timezone,
    HALFNARP_UPSTREAM: env.HALFNARP_UPSTREAM || event.halfnarpUpstream,
    SCHEDULE_UPSTREAM: event.scheduleUpstream,
    HUB_API: event.hubApi,
    FORWARD_VOTES: String(event.forwardVotes),
    TRACKS: event.tracks,
    ROOMS: event.rooms,
  };
}

export interface SessionUser {
  id: string;
  name: string;
  login_key: string;
  session_version: number;
}

export interface Vars {
  /** The logged-in member; null when only the admin cookie is present. */
  user: SessionUser | null;
}

export type AppEnv = { Bindings: Env; Variables: Vars };
export type C = Context<AppEnv>;

export const MAX_NAME = 60;

/** Largest request body we accept (a full selection is ~15 kB). */
export const MAX_BODY_BYTES = 128 * 1024;

/** Parse a JSON object body; anything too large or malformed is null. */
export async function readJson(c: C): Promise<Record<string, unknown> | null> {
  try {
    const text = await c.req.text();
    if (text.length > MAX_BODY_BYTES) return null;
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Rate-limit key for the client. IPv6 users usually control a whole /64 and can use a new address per
 * request, so IPv6 is grouped by its /64 prefix; IPv4 stays per address.
 */
export function clientIp(c: C): string {
  const ip = c.req.header("cf-connecting-ip") ?? "local";
  if (!ip.includes(":")) return ip;
  const [head, tail = ""] = ip.split("::");
  const groups = [...head.split(":").filter(Boolean)];
  const tailGroups = tail.split(":").filter(Boolean);
  while (groups.length + tailGroups.length < 8) groups.push("0");
  return `${[...groups, ...tailGroups].slice(0, 4).map((g) => g.toLowerCase().padStart(4, "0")).join(":")}::/64`;
}

export function parseLabel(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim().slice(0, MAX_NAME);
  return trimmed.length ? trimmed : null;
}

export const NOW_SQL = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";
