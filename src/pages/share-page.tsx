import type { SharedSelection } from "@shared/types";
import { Loader2, LogIn } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Swatch } from "@/components/multi-select";
import { CardGrid, TalkCard, TalkDetailsDialog, TalkWhen } from "@/components/talk-card";
import { DayFilter, onDay, TalkFilters, useFilteredTalks, useTalkFilters } from "@/components/talk-filters";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useHalfnarp } from "@/hooks/use-halfnarp";
import { api } from "@/lib/api";
import type { Talk } from "@/lib/talks";
import { useOpenTalk } from "@/lib/url-state";

/** Public, read-only view of someone's picks: /share/<hash>. No login needed. */
export function SharePage({ hash }: { hash: string }) {
  const { config, tracks, trackByKey, talkByKey, me } = useHalfnarp();
  const [shared, setShared] = useState<SharedSelection | null>(null);
  const [error, setError] = useState<string | null>(null);
  const f = useTalkFilters({ showUnselected: false });
  const [openKey, setOpenKey] = useOpenTalk();

  useEffect(() => {
    api
      .shared(hash)
      .then(setShared)
      .catch((err) => setError(err instanceof Error ? err.message : String(err)));
  }, [hash]);

  const picks = useMemo(() => new Set((shared?.talk_ids ?? []).map(String)), [shared]);
  const isSelected = useCallback((t: Talk) => picks.has(t.key), [picks]);
  const visible = useFilteredTalks(f, isSelected);
  const openTalk = openKey ? talkByKey.get(openKey) : undefined;

  return (
    <div className="flex min-h-svh flex-col">
      <header data-app-header className="sticky top-0 z-30 border-b bg-background/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center gap-3 px-4 py-2 sm:py-3">
          <span className="font-mono text-lg font-bold tracking-tight whitespace-nowrap">
            CCC <span className="text-primary">Planner</span>
          </span>
          <Badge variant="outline" className="h-7 px-2 font-mono text-base font-semibold">
            {config.eventName}
          </Badge>
          <Button variant="outline" size="sm" asChild className="ml-auto">
            <a href="/">
              <LogIn /> {me ? "Open app" : "Log in"}
            </a>
          </Button>
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6">
        {error ? (
          <p className="py-24 text-center text-muted-foreground">{error}</p>
        ) : !shared ? (
          <div className="flex justify-center py-24">
            <Loader2 className="animate-spin text-muted-foreground" />
          </div>
        ) : (
          <>
            <section className="mb-6 space-y-1">
              <h1 className="text-2xl font-bold tracking-tight">{shared.name}'s talks</h1>
              <p className="text-muted-foreground">
                {picks.size} {picks.size === 1 ? "talk" : "talks"} picked for {config.eventName}.
              </p>
            </section>

            <TalkFilters f={f} />

            {f.view === "list" ? (
              <div className="space-y-10">
                {tracks.map((tr) => {
                  const inTrack = visible.filter((t) => t.trackKey === tr.key);
                  if (inTrack.length === 0) return null;
                  return (
                    <section key={tr.key}>
                      <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold">
                        <Swatch color={tr.color} className="size-3" />
                        {tr.name}
                        <span className="text-sm font-normal text-muted-foreground">{inTrack.length} {inTrack.length === 1 ? "talk" : "talks"}</span>
                      </h2>
                      <CardGrid>
                        {inTrack.map((t) => (
                          <TalkCard
                            key={t.key}
                            talk={t}
                            track={tr}
                            selected={picks.has(t.key)}
                            meta={<TalkWhen talk={t} />}
                            onShowDetails={() => setOpenKey(t.key)}
                          />
                        ))}
                      </CardGrid>
                    </section>
                  );
                })}
                {visible.length === 0 && (
                  <p className="py-16 text-center text-muted-foreground">
                    {picks.size === 0 ? `${shared.name} hasn't picked any talks yet.` : "No talks match your filters."}
                  </p>
                )}
              </div>
            ) : (
              <>
                <div className="mb-4 flex justify-end">
                  <DayFilter f={f} />
                </div>
                <CardGrid>
                  {visible
                    .filter((t) => onDay(t, f.day))
                    .sort((a, b) => (a.start?.getTime() ?? 0) - (b.start?.getTime() ?? 0))
                    .map((t) => (
                      <TalkCard
                        key={t.key}
                        talk={t}
                        track={trackByKey.get(t.trackKey)}
                        selected={picks.has(t.key)}
                        meta={<TalkWhen talk={t} />}
                        onShowDetails={() => setOpenKey(t.key)}
                      />
                    ))}
                </CardGrid>
              </>
            )}
          </>
        )}

        {openTalk && (
          <TalkDetailsDialog
            talk={openTalk}
            track={trackByKey.get(openTalk.trackKey)}
            meta={<TalkWhen talk={openTalk} />}
            open
            onOpenChange={(o) => !o && setOpenKey(null)}
          />
        )}
      </main>
    </div>
  );
}
