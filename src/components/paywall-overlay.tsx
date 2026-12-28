import type { SessionResponse } from "@shared/types";
import { Dialog as DialogPrimitive } from "radix-ui";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { nextPaywall, type PaywallCheck, shouldCheckPaywall } from "@/lib/paywall";
import { getSession, onSession } from "@/lib/session";

export const PAYWALL_TEXT = "you reached the paywall, please provide a mate to the admin to remove it";
const RECHECK_MS = 30_000;

const block = (e: Event) => e.preventDefault();

/**
 * Shows a centered, blurred-backdrop popup over the app for a member the admin has put behind the paywall. It can't be closed: no close
 * button, Escape and clicks outside do nothing. Only the admin can switch it on or off; while a member
 * session exists, /api/me is re-checked every 30 s, when the tab becomes visible or focused, and right
 * after logging in, so both directions apply without a reload. Admin sessions are never checked.
 */
export function PaywallOverlay() {
  const [session, setSession] = useState<SessionResponse | null>(null);
  const [active, setActive] = useState(false);

  // Reuse the session AccessGate already fetched (and its updates after login/logout).
  useEffect(() => {
    const off = onSession(setSession);
    void getSession().then(setSession);
    return off;
  }, []);

  useEffect(() => {
    if (!shouldCheckPaywall(session)) {
      setActive(false);
      return;
    }
    let alive = true;
    const check = async () => {
      if (document.visibilityState === "hidden") return;
      const result: PaywallCheck = await api.me().then(
        (me) => ({ ok: true, paywall: me.paywall }),
        () => ({ ok: false }),
      );
      if (alive) setActive((prev) => nextPaywall(prev, session, result));
    };
    void check();
    const id = window.setInterval(check, RECHECK_MS);
    const onVisible = () => document.visibilityState === "visible" && void check();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", check);
    return () => {
      alive = false;
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", check);
    };
  }, [session]);

  if (!active) return null;
  return (
    <DialogPrimitive.Root open onOpenChange={() => {}}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-[1000] bg-background/30 backdrop-blur-md" />
        <DialogPrimitive.Content
          aria-modal="true"
          onEscapeKeyDown={block}
          onPointerDownOutside={block}
          onInteractOutside={block}
          className="fixed top-1/2 left-1/2 z-[1001] flex w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-4 rounded-lg border bg-background p-6 text-center shadow-lg outline-none"
        >
          <div className="text-6xl" aria-hidden>
            🧉
          </div>
          <DialogPrimitive.Title className="text-lg font-semibold">{PAYWALL_TEXT}</DialogPrimitive.Title>
          <DialogPrimitive.Description className="sr-only">Only the admin can remove the paywall.</DialogPrimitive.Description>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
