import { Database } from "bun:sqlite";
import { beforeAll, describe, expect, test } from "bun:test";
import event from "../config/event.json";
import { sqliteAsD1 } from "../server/d1";
import { migrate } from "../server/migrate";
import { installGlobals, rateLimiter } from "../server/platform";
import app from "../worker/app";
import { withEvent } from "../worker/env";

// The real app on an in-memory SQLite, like the Docker server.
installGlobals();
const db = new Database(":memory:");
migrate(db, "migrations");
const env = withEvent(
  {
    DB: sqliteAsD1(db),
    ASSETS: { fetch: async () => new Response("spa") } as unknown as Fetcher,
    API_LIMITER: rateLimiter(1000, 60),
    AUTH_LIMITER: rateLimiter(1000, 60),
    WRITE_LIMITER: rateLimiter(1000, 60),
    ADMIN_LIMITER: rateLimiter(1000, 60),
    SESSION_SECRET: "s".repeat(32),
    ADMIN_PASSWORD: "p".repeat(20),
  } as never,
  event,
);
const ctx = { waitUntil: () => {}, passThroughOnException: () => {} } as unknown as ExecutionContext;

async function call(method: string, path: string, cookie = "", body?: unknown) {
  const res = await app.fetch(
    new Request(`https://planner.test${path}`, {
      method,
      headers: { "content-type": "application/json", cookie },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    env,
    ctx,
  );
  const setCookie = res.headers.get("set-cookie")?.split(";")[0] ?? "";
  const text = await res.text();
  return { status: res.status, json: text ? JSON.parse(text) : null, setCookie };
}

let admin = "";
let member = "";
let memberId = "";

beforeAll(async () => {
  admin = (await call("POST", "/api/session/admin", "", { password: "p".repeat(20) })).setCookie;
  const created = await call("POST", "/api/admin/members", admin, { name: "Paywalled" });
  memberId = created.json.id;
  member = (await call("POST", "/api/session/login", "", { code: created.json.login_code })).setCookie;
});

const paywallOf = async () => (await call("GET", "/api/me", member)).json.paywall;
const adminRow = async () => (await call("GET", "/api/admin/members", admin)).json.find((m: { id: string }) => m.id === memberId);

describe("member paywall", () => {
  test("is off for new members, in /api/me and the admin list", async () => {
    expect(await paywallOf()).toBe(false);
    expect((await adminRow()).paywall).toBe(false);
  });

  test("admin rejects a non-boolean paywall", async () => {
    const res = await call("PATCH", `/api/admin/members/${memberId}`, admin, { paywall: "yes" });
    expect(res.status).toBe(400);
    expect(await paywallOf()).toBe(false);
  });

  test("members can't reach the admin endpoint", async () => {
    expect((await call("PATCH", `/api/admin/members/${memberId}`, member, { paywall: true })).status).toBe(401);
    expect(await paywallOf()).toBe(false);
  });

  test("admin switches it on, the member can't clear it, admin switches it off", async () => {
    expect((await call("PATCH", `/api/admin/members/${memberId}`, admin, { paywall: true })).status).toBe(204);
    expect(await paywallOf()).toBe(true);
    expect((await adminRow()).paywall).toBe(true);

    // Every member-facing write, with paywall:false smuggled in.
    await call("PATCH", "/api/me/preferences", member, { paywall: false, showUnselected: true });
    await call("PATCH", "/api/me", member, { paywall: false, share_with_team: true });
    await call("PUT", "/api/me", member, { paywall: false, talk_ids: [] });
    expect(await paywallOf()).toBe(true);
    expect((await call("GET", "/api/me", member)).json.preferences).not.toHaveProperty("paywall");

    expect((await call("PATCH", `/api/admin/members/${memberId}`, admin, { paywall: false })).status).toBe(204);
    expect(await paywallOf()).toBe(false);
  });
});
