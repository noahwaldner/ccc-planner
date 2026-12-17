import type { AppSettings } from "../shared/types";
import type { Env } from "./env";

/** Used until the admin saves something. */
export const DEFAULT_SETTINGS: AppSettings = {
  teamVisibilityToggle: true,
  halfnarpLink: false,
};

/** Per-isolate cache so settings don't cost a D1 read on every request. Changes apply within CACHE_MS. */
const CACHE_MS = 30_000;
let cached: { value: AppSettings; until: number } | null = null;

export async function getSettings(env: Env): Promise<AppSettings> {
  if (cached && cached.until > Date.now()) return cached.value;
  const row = await env.DB.prepare("SELECT value FROM settings WHERE key = 'app'").first<{ value: string }>();
  let stored: Partial<AppSettings> = {};
  try {
    stored = row ? JSON.parse(row.value) : {};
  } catch {
    // ignore a broken row; defaults apply
  }
  const value = { ...DEFAULT_SETTINGS, ...stored };
  cached = { value, until: Date.now() + CACHE_MS };
  return value;
}

export async function saveSettings(env: Env, patch: Partial<AppSettings>): Promise<AppSettings> {
  const value = { ...(await getSettings(env)), ...patch };
  await env.DB.prepare(
    "INSERT INTO settings (key, value) VALUES ('app', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
  )
    .bind(JSON.stringify(value))
    .run();
  cached = { value, until: Date.now() + CACHE_MS };
  return value;
}

// ---------------------------------------------------------------- admin session epoch
// Stored next to the settings but never sent to members. "Sign out of admin" bumps it, which ends every
// admin session (on all devices) within EPOCH_CACHE_MS.

const EPOCH_CACHE_MS = 30_000;
let epochCache: { value: number; until: number } | null = null;

export async function getAdminEpoch(env: Env): Promise<number> {
  if (epochCache && epochCache.until > Date.now()) return epochCache.value;
  const row = await env.DB.prepare("SELECT value FROM settings WHERE key = 'admin_epoch'").first<{ value: string }>();
  const value = Number(row?.value ?? 0) || 0;
  epochCache = { value, until: Date.now() + EPOCH_CACHE_MS };
  return value;
}

export async function bumpAdminEpoch(env: Env): Promise<void> {
  const value = (await getAdminEpoch(env)) + 1;
  await env.DB.prepare(
    "INSERT INTO settings (key, value) VALUES ('admin_epoch', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
  )
    .bind(String(value))
    .run();
  epochCache = { value, until: Date.now() + EPOCH_CACHE_MS };
}
