import type { SessionResponse } from "@shared/types";
import { api } from "@/lib/api";

/**
 * The current /api/session result, shared app-wide: AccessGate publishes it (first check, invite-link
 * login, logout), other parts (the paywall) subscribe instead of asking the server again.
 */
export const LOGGED_OUT: SessionResponse = { member: false, admin: false, name: null };

let current: SessionResponse | null = null;
let inflight: Promise<SessionResponse> | null = null;
const listeners = new Set<(s: SessionResponse) => void>();

export function setSession(s: SessionResponse) {
  current = s;
  for (const fn of listeners) fn(s);
}

/** Ask the server again (e.g. right after logging in) and tell everyone. */
export function refreshSession(): Promise<SessionResponse> {
  const p = api.session().catch(() => LOGGED_OUT);
  inflight = p;
  return p.then((s) => {
    if (inflight === p) setSession(s);
    return s;
  });
}

/** The known session, or the one being fetched; fetches once if nobody has yet (e.g. on /share pages). */
export function getSession(): Promise<SessionResponse> {
  if (current) return Promise.resolve(current);
  return inflight ?? refreshSession();
}

export function onSession(fn: (s: SessionResponse) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
