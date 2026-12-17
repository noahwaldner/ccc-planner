import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import event from "../config/event.json";
import { loadConfig } from "../server/config";
import { sqliteAsD1 } from "../server/d1";
import { clientAddress, parseHeadersFile, publicRequest, staticFiles } from "../server/http";
import { migrate } from "../server/migrate";
import { rateLimiter } from "../server/platform";
import { parseEvent } from "../shared/event";
import { withEvent } from "../worker/env";

const env = {
  SESSION_SECRET: "s".repeat(32),
  ADMIN_PASSWORD: "p".repeat(20),
  PUBLIC_URL: "https://planner.example.org",
};

describe("event.json", () => {
  test("the committed file is valid", () => {
    expect(parseEvent(event).eventId).toBe(event.eventId);
  });

  test("errors name the bad field", () => {
    expect(() => parseEvent({ ...event, timezone: "Berlin" })).toThrow("timezone");
    expect(() => parseEvent({ ...event, forwardVotes: "false" })).toThrow("forwardVotes");
    expect(() => parseEvent({ ...event, tracks: { "53": {} } })).toThrow("tracks.53.name");
    expect(() => parseEvent({ ...event, rooms: { "28": 1 } })).toThrow("rooms.28");
  });

  test("only HALFNARP_UPSTREAM can be overridden from the environment", () => {
    const base = { EVENT_ID: "other" } as never;
    expect(withEvent(base, event)).toMatchObject({ EVENT_ID: event.eventId, HALFNARP_UPSTREAM: event.halfnarpUpstream });
    expect(withEvent({ HALFNARP_UPSTREAM: "http://x/" } as never, event).HALFNARP_UPSTREAM).toBe("http://x/");
  });
});

describe("environment", () => {
  test("defaults", () => {
    expect(loadConfig(env)).toMatchObject({ publicOrigin: "https://planner.example.org", port: 3000, trustProxy: false });
  });

  test("refuses settings that can't work", () => {
    expect(() => loadConfig({ ...env, SESSION_SECRET: "short" })).toThrow("SESSION_SECRET");
    expect(() => loadConfig({ ...env, ADMIN_PASSWORD: "" })).toThrow("ADMIN_PASSWORD");
    expect(() => loadConfig({ ...env, PUBLIC_URL: "https://example.org/planner" })).toThrow("PUBLIC_URL");
    expect(() => loadConfig({ ...env, PUBLIC_URL: "http://192.168.1.5:3000" })).toThrow("https://");
    expect(() => loadConfig({ ...env, CONFIG_FILE: "missing.json" })).toThrow("missing.json");
    expect(loadConfig({ ...env, PUBLIC_URL: "http://localhost:3000" }).publicOrigin).toBe("http://localhost:3000");
  });
});

describe("database", () => {
  test("migrations apply once", () => {
    const db = new Database(":memory:");
    expect(migrate(db, "migrations").length).toBeGreaterThan(0);
    expect(migrate(db, "migrations")).toEqual([]);
  });

  test("behaves like D1", async () => {
    const db = new Database(":memory:");
    db.run("CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT)");
    const d1 = sqliteAsD1(db);
    await d1.prepare("INSERT INTO t VALUES (?, ?)").bind(1, "a").run();
    expect(await d1.prepare("UPDATE t SET v = ? WHERE id = ? RETURNING v").bind("b", 1).first<{ v: string }>()).toEqual({ v: "b" });
    expect(await d1.prepare("SELECT * FROM t WHERE id = 9").first()).toBeNull();
    const failing = d1.batch([
      d1.prepare("INSERT INTO t VALUES (2, 'x')"),
      d1.prepare("INSERT INTO t VALUES (1, 'duplicate')"),
    ]);
    expect(failing).rejects.toThrow("UNIQUE");
    expect((await d1.prepare("SELECT id FROM t").all()).results).toEqual([{ id: 1 }]);
  });
});

describe("http", () => {
  test("client address", () => {
    expect(clientAddress("::ffff:10.0.0.2", "1.1.1.1, 2.2.2.2", true)).toBe("2.2.2.2");
    expect(clientAddress("::ffff:10.0.0.2", "1.1.1.1", false)).toBe("10.0.0.2");
    expect(clientAddress("2001:db8::1", null, true)).toBe("2001:db8::1");
  });

  test("requests are moved to the public address and can't fake their IP", () => {
    const req = new Request("http://app:3000//evil.example/api?x=1", { headers: { "cf-connecting-ip": "9.9.9.9" } });
    const out = publicRequest(req, "https://planner.example.org", "2.2.2.2");
    expect(out.url).toBe("https://planner.example.org//evil.example/api?x=1");
    expect(out.headers.get("cf-connecting-ip")).toBe("2.2.2.2");
  });

  test("security headers come from public/_headers, for this host only", async () => {
    const headers = new Map(parseHeadersFile(await Bun.file("public/_headers").text()));
    expect(headers.get("Content-Security-Policy")).toContain("default-src 'self'");
    expect(headers.get("Strict-Transport-Security")).toBe("max-age=31536000");
  });

  test("static files stay inside their folder", async () => {
    const serve = staticFiles("public", []);
    const get = async (p: string) => (await serve(new Request(`http://x${p}`))).text();
    expect(await get("/llms.txt")).toContain("CCC Planner");
    // Anything else falls back to index.html, which public/ doesn't have.
    expect(get("/..%2fpackage.json")).rejects.toThrow();
    expect(get("/_headers")).rejects.toThrow();
  });
});

test("rate limiter counts per key and resets after the period", async () => {
  let now = 0;
  const limiter = rateLimiter(2, 60, () => now);
  const hit = async (key: string) => (await limiter.limit({ key })).success;
  expect([await hit("a"), await hit("a"), await hit("a"), await hit("b")]).toEqual([true, true, false, true]);
  now = 60_000;
  expect(await hit("a")).toBe(true);
});
