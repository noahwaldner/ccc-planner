import type { SessionResponse } from "@shared/types";

/** Outcome of one /api/me check; a failed fetch carries no answer. */
export type PaywallCheck = { ok: true; paywall: boolean } | { ok: false };

/** Only member sessions are checked; admin sessions (even with a member cookie too) never are. */
export function shouldCheckPaywall(session: SessionResponse | null): boolean {
  return !!session?.member && !session.admin;
}

/** Whether to show the popup after a check. A failed fetch keeps the previous state; the next check retries. */
export function nextPaywall(prev: boolean, session: SessionResponse | null, check: PaywallCheck): boolean {
  if (!shouldCheckPaywall(session)) return false;
  return check.ok ? check.paywall : prev;
}
