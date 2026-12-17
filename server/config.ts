import { readFileSync } from "node:fs";
import { type EventConfig, parseEvent } from "../shared/event";

export interface ServerConfig {
  sessionSecret: string;
  adminPassword: string;
  /** Origin people open in the browser, e.g. "https://planner.example.org". */
  publicOrigin: string;
  trustProxy: boolean;
  port: number;
  databasePath: string;
  halfnarpUpstream?: string;
  event: EventConfig;
}

/** Reads the environment and event.json. Throws an error that says which setting to fix. */
export function loadConfig(env: Record<string, string | undefined>): ServerConfig {
  const sessionSecret = env.SESSION_SECRET ?? "";
  if (sessionSecret.length < 32) throw new Error("SESSION_SECRET must be set to 32+ characters (openssl rand -base64 32)");
  const adminPassword = env.ADMIN_PASSWORD ?? "";
  if (adminPassword.length < 20) throw new Error("ADMIN_PASSWORD must be set to 20+ characters (openssl rand -base64 24)");

  const url = URL.canParse(env.PUBLIC_URL ?? "") ? new URL(env.PUBLIC_URL!) : null;
  if (!url || !/^https?:$/.test(url.protocol) || url.pathname !== "/" || url.search || url.hash) {
    throw new Error("PUBLIC_URL must be the address people open, without a path (https://planner.example.org)");
  }
  // Login cookies are `Secure`: browsers drop them on plain http, so nobody could log in.
  if (url.protocol === "http:" && !["localhost", "127.0.0.1"].includes(url.hostname)) {
    throw new Error("PUBLIC_URL must start with https:// (plain http only works for localhost)");
  }

  const trustProxy = env.TRUST_PROXY || "false";
  if (!["true", "false"].includes(trustProxy)) throw new Error("TRUST_PROXY must be true or false");
  const port = Number(env.PORT || 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("PORT must be a port number");
  if (env.HALFNARP_UPSTREAM && !URL.canParse(env.HALFNARP_UPSTREAM)) throw new Error("HALFNARP_UPSTREAM must be a URL");

  const file = env.CONFIG_FILE || "config/event.json";
  let event: EventConfig;
  try {
    event = parseEvent(JSON.parse(readFileSync(file, "utf8")));
  } catch (err) {
    throw new Error(`${file}: ${err instanceof Error ? err.message : err}`);
  }

  return {
    sessionSecret,
    adminPassword,
    publicOrigin: url.origin,
    trustProxy: trustProxy === "true",
    port,
    databasePath: env.DATABASE_PATH || "data/ccc-planner.sqlite",
    halfnarpUpstream: env.HALFNARP_UPSTREAM || undefined,
    event,
  };
}
