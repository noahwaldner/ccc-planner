import { Database } from "bun:sqlite";
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import app from "../worker/app";
import { MAX_BODY_BYTES, withEvent } from "../worker/env";
import { loadConfig, type ServerConfig } from "./config";
import { sqliteAsD1 } from "./d1";
import { clientAddress, gzip, parseHeadersFile, publicRequest, staticFiles } from "./http";
import { migrate } from "./migrate";
import { installGlobals, rateLimiter } from "./platform";

/** Docker entry point: the same app as on Cloudflare, on Bun with a SQLite file. Run from the project root. */

const CLIENT_DIR = "dist/client";

function readConfig(): ServerConfig {
  try {
    return loadConfig(process.env);
  } catch (err) {
    console.error(`Configuration error: ${err instanceof Error ? err.message : err}`);
    process.exit(1);
    throw err; // not reached; the types don't know that exit() never returns
  }
}

const config = readConfig();
installGlobals();

mkdirSync(path.dirname(config.databasePath), { recursive: true });
const db = new Database(config.databasePath, { create: true });
db.run("PRAGMA journal_mode = WAL");
db.run("PRAGMA busy_timeout = 5000");
const applied = migrate(db, "migrations");
if (applied.length) console.log(`Applied migrations: ${applied.join(", ")}`);

const assets = staticFiles(CLIENT_DIR, parseHeadersFile(readFileSync(path.join(CLIENT_DIR, "_headers"), "utf8")));

const env = withEvent(
  {
    DB: sqliteAsD1(db),
    ASSETS: { fetch: assets } as unknown as Fetcher,
    // Same limits as in wrangler.jsonc.
    API_LIMITER: rateLimiter(120, 60),
    AUTH_LIMITER: rateLimiter(8, 60),
    WRITE_LIMITER: rateLimiter(30, 60),
    ADMIN_LIMITER: rateLimiter(10, 60),
    SESSION_SECRET: config.sessionSecret,
    ADMIN_PASSWORD: config.adminPassword,
    HALFNARP_UPSTREAM: config.halfnarpUpstream,
    HUB_API_TOKEN: process.env.HUB_API_TOKEN || undefined,
  },
  config.event,
);

/** Work that continues after the response (e.g. syncing to halfnarp); finished before shutting down. */
const background = new Set<Promise<unknown>>();
const ctx = {
  waitUntil(promise: Promise<unknown>) {
    const tracked = promise.catch((err) => console.error("background task failed", err)).finally(() => background.delete(tracked));
    background.add(tracked);
  },
  passThroughOnException() {},
} as unknown as ExecutionContext;

const server = Bun.serve({
  port: config.port,
  // A little above the app's own limit, which answers with a readable error.
  maxRequestBodySize: MAX_BODY_BYTES * 2,
  async fetch(req, srv) {
    const { pathname } = new URL(req.url);
    // Like `run_worker_first` in wrangler.jsonc: only these paths reach the app.
    if (!pathname.startsWith("/api/") && !pathname.startsWith("/-/")) return gzip(req, await assets(req));
    const ip = clientAddress(srv.requestIP(req)?.address, req.headers.get("x-forwarded-for"), config.trustProxy);
    return gzip(req, await app.fetch(publicRequest(req, config.publicOrigin, ip), env, ctx));
  },
});

console.log(`CCC Planner (${config.event.eventName}) listens on port ${server.port}, public address ${config.publicOrigin}`);

async function shutdown() {
  await server.stop();
  await Promise.all(background);
  db.close();
  process.exit(0);
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
