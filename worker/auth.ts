/**
 * Stateless, signed tokens. Verifying them needs no database access, so
 * unauthenticated traffic is rejected before it can cost any D1 reads/writes.
 */

import {
  bytesToCode,
  isValidCode,
  LOGIN_CHECK_LENGTH,
  LOGIN_CODE_LENGTH,
  LOGIN_KEY_LENGTH,
  normalizeCode,
} from "../shared/codes";

const enc = new TextEncoder();
const keyCache = new Map<string, Promise<CryptoKey>>();

function hmacKey(secret: string) {
  let key = keyCache.get(secret);
  if (!key) {
    key = crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    keyCache.set(secret, key);
  }
  return key;
}

function b64url(bytes: ArrayBuffer): string {
  return btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

async function sign(secret: string, message: string): Promise<string> {
  const sig = await crypto.subtle.sign("HMAC", await hmacKey(secret), enc.encode(message));
  return b64url(sig).slice(0, 22); // 128 bits
}

const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

/**
 * Public share id: 64 hex chars like halfnarp's `hashed_uid`, but keyed with the server secret.
 * A plain sha256 of our 50-bit login key could be reversed offline in hours; an HMAC can't.
 */
export async function shareHash(secret: string, loginKey: string): Promise<string> {
  return hex(await crypto.subtle.sign("HMAC", await hmacKey(secret), enc.encode(`share:${loginKey}`)));
}

/** Constant-time compare for equal-length values (tokens, codes). */
export function safeEqual(a: string, b: string): boolean {
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  if (ab.byteLength !== bb.byteLength) return false;
  return crypto.subtle.timingSafeEqual(ab, bb);
}

/** Constant-time compare that also hides the length of the secret (hashes both sides first). */
export async function safeEqualSecret(input: string, secret: string): Promise<boolean> {
  const [a, b] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(input)),
    crypto.subtle.digest("SHA-256", enc.encode(secret)),
  ]);
  return crypto.subtle.timingSafeEqual(a, b);
}

// ---------------------------------------------------------------- login codes

/** Login code = secret key + HMAC checksum. The checksum lets us reject typos/guesses without D1. */
export async function loginCode(secret: string, key: string): Promise<string> {
  const sig = await crypto.subtle.sign("HMAC", await hmacKey(secret), enc.encode(`login:${key}`));
  return key + bytesToCode(new Uint8Array(sig), LOGIN_CHECK_LENGTH);
}

/** Returns the login key if the code's checksum is valid. No DB access. */
export async function verifyLoginCode(secret: string, rawCode: string): Promise<string | null> {
  const code = normalizeCode(rawCode);
  if (!isValidCode(code, LOGIN_CODE_LENGTH)) return null;
  const key = code.slice(0, LOGIN_KEY_LENGTH);
  return safeEqual(code, await loginCode(secret, key)) ? key : null;
}

// ---------------------------------------------------------------- member session

/**
 * Subject = member's login key + session version. A new code, a block, or "log out on all devices"
 * (version bump) ends existing sessions. `__Host-` pins the cookie to this exact host, so sibling
 * subdomains can't set or overwrite it.
 */
export const SESSION_COOKIE = "__Host-ccc_session";
export const SESSION_TTL_DAYS = 180;

export async function sessionToken(secret: string, loginKey: string, version: number) {
  const exp = Math.floor(Date.now() / 1000) + SESSION_TTL_DAYS * 86400;
  const subject = `${loginKey}-${version}`;
  return `${subject}.${exp}.${await sign(secret, `session:${subject}.${exp}`)}`;
}

export async function verifySessionToken(secret: string, token: string): Promise<{ key: string; version: number } | null> {
  const [subject, exp, sig, extra] = token.split(".");
  if (!subject || !exp || !sig || extra !== undefined || Number(exp) < Date.now() / 1000) return null;
  if (!safeEqual(sig, await sign(secret, `session:${subject}.${exp}`))) return null;
  const [key, version] = subject.split("-");
  return key && /^\d+$/.test(version ?? "") ? { key, version: Number(version) } : null;
}

// ---------------------------------------------------------------- admin session

export const ADMIN_COOKIE = "__Host-ccc_admin";
export const ADMIN_TTL_HOURS = 12;

/**
 * The password and an "epoch" are part of the signed message: changing the password, or signing out
 * (which bumps the epoch), ends every admin session.
 */
export async function adminToken(secret: string, password: string, epoch: number) {
  const exp = Math.floor(Date.now() / 1000) + ADMIN_TTL_HOURS * 3600;
  return `${exp}.${await sign(secret, `admin:${exp}:${epoch}:${password}`)}`;
}

export async function verifyAdminToken(secret: string, password: string, epoch: number, token: string): Promise<boolean> {
  const [exp, sig, extra] = token.split(".");
  if (!exp || !sig || extra !== undefined || Number(exp) < Date.now() / 1000) return false;
  return safeEqual(sig, await sign(secret, `admin:${exp}:${epoch}:${password}`));
}
