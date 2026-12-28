import { Loader2 } from "lucide-react";
import { AccessGate } from "@/components/access-gate";
import { PaywallOverlay } from "@/components/paywall-overlay";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { HalfnarpProvider, type LoadState } from "@/hooks/use-halfnarp";
import { usePathname } from "@/lib/router";
import { AdminGate } from "@/pages/admin-page";
import { HalfnarpPage, type Section } from "@/pages/halfnarp-page";
import { SharePage } from "@/pages/share-page";

function sectionFor(path: string): Section {
  if (path === "/admin" || path.startsWith("/admin/")) return "admin";
  if (path.startsWith("/team")) return "team";
  return "personal";
}

const loadingFallback = (s: LoadState) => (
  <div className="flex min-h-svh flex-col items-center justify-center gap-3 p-6 text-center text-muted-foreground">
    {s.kind === "loading" ? (
      <>
        <Loader2 className="animate-spin" /> Loading talks…
      </>
    ) : (
      <>
        <p>Couldn't load the talk list.</p>
        <p className="font-mono text-xs">{s.kind === "error" ? s.message : ""}</p>
      </>
    )}
  </div>
);

function Routes() {
  const path = usePathname();
  const section = sectionFor(path);

  // Public share pages: no login, read-only.
  const shareHash = path.match(/^\/share\/([0-9a-fA-F]{64})\/?$/)?.[1];
  if (shareHash)
    return (
      <HalfnarpProvider fallback={loadingFallback}>
        <SharePage hash={shareHash.toLowerCase()} />
      </HalfnarpProvider>
    );

  // One stable tree for all pages, so switching Personal / Team / Admin never reloads the talk list.
  // AdminGate shows the password form on /admin; the admin cookie also passes the login gate.
  return (
    <AdminGate active={section === "admin"}>
      <AccessGate>
        <HalfnarpProvider fallback={loadingFallback}>
          <HalfnarpPage section={section} />
        </HalfnarpProvider>
      </AccessGate>
    </AdminGate>
  );
}

export default function App() {
  return (
    <TooltipProvider delayDuration={150}>
      <Routes />
      <PaywallOverlay />
      <Toaster position="bottom-center" offset={84} />
    </TooltipProvider>
  );
}
