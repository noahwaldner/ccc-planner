import { Dialog as DialogPrimitive } from "radix-ui";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";

export const PAYWALL_TEXT = "you reached the paywall, please provide a mate to the admin to remove it";
const RECHECK_MS = 30_000;

const block = (e: Event) => e.preventDefault();

/**
 * Covers the whole app for a member the admin has put behind the paywall. It can't be closed: no close
 * button, Escape and clicks outside do nothing. Only the admin can lift it; while shown, /api/me is
 * re-checked every 30 s so it disappears without a reload. Admin sessions never see it.
 */
export function PaywallOverlay() {
  const [active, setActive] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const session = await api.session().catch(() => null);
      if (!session?.member || session.admin) return;
      const me = await api.me().catch(() => null);
      if (!cancelled && me?.paywall) setActive(true);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!active) return;
    const id = window.setInterval(async () => {
      const me = await api.me().catch(() => null);
      if (me && !me.paywall) setActive(false);
    }, RECHECK_MS);
    return () => window.clearInterval(id);
  }, [active]);

  if (!active) return null;
  return (
    <DialogPrimitive.Root open onOpenChange={() => {}}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-[1000] bg-background/95 backdrop-blur-sm" />
        <DialogPrimitive.Content
          aria-modal="true"
          onEscapeKeyDown={block}
          onPointerDownOutside={block}
          onInteractOutside={block}
          className="fixed inset-0 z-[1001] flex flex-col items-center justify-center gap-4 p-6 text-center outline-none"
        >
          <div className="text-6xl" aria-hidden>
            🧉
          </div>
          <DialogPrimitive.Title className="max-w-md text-lg font-semibold sm:text-xl">{PAYWALL_TEXT}</DialogPrimitive.Title>
          <DialogPrimitive.Description className="sr-only">Only the admin can remove the paywall.</DialogPrimitive.Description>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
