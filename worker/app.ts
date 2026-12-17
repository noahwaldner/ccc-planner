import { Hono } from "hono";
import type { AppConfig } from "../shared/types";
import { admin } from "./admin";
import { type AppEnv, MAX_BODY_BYTES } from "./env";
import { calendar, halfnarp, halfnarpImport, me, share, team } from "./halfnarp";
import { rateLimit, requireAdmin, requireMember, requireUser, session } from "./session";
import { v1 } from "./v1";

/**
 * The app itself, the same on every platform. Entry points: worker/index.ts (Cloudflare), server/index.ts (Docker).
 *
 * Cost model (Cloudflare free plan): the SPA is served as static assets (free, no Worker run).
 * Only /api/* and /-/* invoke the Worker. Every one of those is rate limited per IP (IPv6: per /64),
 * writes additionally per member, and every route that touches member data sits behind a signed cookie
 * that is verified without touching D1. Browser security headers for the app: public/_headers.
 */
// strict: false so "/-/talkpreferences/" (what the original client POSTs to) matches too.
const app = new Hono<AppEnv>({ strict: false });

// Fail closed: without a real SESSION_SECRET, logins and share links would be signed with a guessable key.
app.use("/api/*", async (c, next) => {
  if (!c.env.SESSION_SECRET || c.env.SESSION_SECRET.length < 32) {
    return c.json({ error: "Server not configured: set the SESSION_SECRET secret (32+ characters)." }, 503);
  }
  await next();
});

app.use("/api/*", rateLimit("API_LIMITER"));
app.use("/-/*", rateLimit("API_LIMITER"));

/**
 * Cross-site request protection for anything that changes data. Cookies are SameSite, but every
 * subdomain of the host's domain counts as the same "site"; the Origin check closes that gap. Browsers always
 * send Origin (and Sec-Fetch-Site) on these requests; non-browser clients don't carry anyone's cookies.
 */
app.use("*", async (c, next) => {
  if (!["GET", "HEAD", "OPTIONS"].includes(c.req.method)) {
    const origin = c.req.header("origin");
    const fetchSite = c.req.header("sec-fetch-site");
    if ((origin && origin !== new URL(c.req.url).origin) || (fetchSite && fetchSite !== "same-origin")) {
      return c.json({ error: "Cross-site request blocked." }, 403);
    }
    if (Number(c.req.header("content-length") ?? 0) > MAX_BODY_BYTES) {
      return c.json({ error: "Request too large." }, 413);
    }
  }
  await next();
  c.header("x-content-type-options", "nosniff");
  c.header("referrer-policy", "same-origin");
  c.header("x-frame-options", "DENY");
  c.header("cache-control", c.res.headers.get("cache-control") ?? "no-store");
});

// Public: needed to render the login screen. Static values, no D1.
app.get("/api/config", (c) =>
  c.json<AppConfig>(
    {
      eventName: c.env.EVENT_NAME,
      tracks: c.env.TRACKS ?? {},
      rooms: c.env.ROOMS ?? {},
      timezone: c.env.TIMEZONE ?? "Europe/Berlin",
    },
    200,
    { "cache-control": "public, max-age=300" },
  ),
);

app.route("/api/session", session);

app.use("/api/admin/*", requireAdmin);
app.route("/api/admin", admin);

app.use("/api/team", requireMember);
app.route("/api/team", team);

app.use("/api/me", requireUser);
app.use("/api/me/*", requireUser);
app.route("/api/me", me);

// Public: the talk list is public CCC data, proxied and edge-cached (no D1), and /share pages need it.
app.route("/-/talkpreferences", halfnarp);

// Public share links (/share/<hash>), like halfnarp's /public/<hash>. One indexed D1 read, rate limited.
app.route("/api/share", share);

// Public live calendar feeds (/api/calendar/<hash>.ics), keyed by the same share id. One indexed D1 read.
app.route("/api/calendar", calendar);

app.use("/api/halfnarp/*", requireUser);
app.route("/api/halfnarp", halfnarpImport);

// Public REST API for scripts and AI agents (login code as Bearer, not cookies). Docs: /api/v1/openapi.json, /llms.txt.
app.route("/api/v1", v1);

app.all("/api/*", (c) => c.json({ error: "not found" }, 404));
app.all("/-/*", (c) => c.json({ error: "not found" }, 404));

// Everything else is the SPA.
app.all("*", (c) => c.env.ASSETS.fetch(c.req.raw));

export default app;
