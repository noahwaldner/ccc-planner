import { CalendarSync, Check, ChevronDown, Copy, KeyRound, Loader2, LogOut, RefreshCw, Share2, Star, UserPlus } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { ConflictList } from "@/components/conflict-list";
import { LoginCodeDialog } from "@/components/login-code-dialog";
import { Swatch } from "@/components/multi-select";
import { ScheduleBlock, ScheduleGrid } from "@/components/schedule-grid";
import { ShareDialog } from "@/components/share-dialog";
import { CardGrid, TalkCard, TalkDetailsDialog, TalkWhen } from "@/components/talk-card";
import { DayFilter, onDay, TalkFilters, useFilteredTalks, useTalkFilters } from "@/components/talk-filters";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useHalfnarp, type SyncStatus } from "@/hooks/use-halfnarp";
import { api } from "@/lib/api";
import { clashLosers, dayConflicts, type TalkConflict } from "@/lib/bands";
import { calendarFeedUrl } from "@/lib/ics";
import { copyToClipboard, navigate } from "@/lib/router";
import { useOpenTalk } from "@/lib/url-state";
import { formatTime, type Talk } from "@/lib/talks";
import { cn } from "@/lib/utils";
import { AdminDashboard } from "@/pages/admin-page";
import { TeamView } from "@/pages/team-view";

export type Section = "personal" | "team" | "admin";

function StatusText({ status }: { status: SyncStatus }) {
  const map = {
    saving: { icon: <Loader2 className="size-3.5 animate-spin" />, text: "Saving…" },
    saved: { icon: <Check className="size-3.5" />, text: "Saved" },
    error: { icon: <RefreshCw className="size-3.5" />, text: "Save failed" },
  }[status];
  return (
    <span
      title={map.text}
      className={cn("flex items-center gap-1.5 text-xs text-muted-foreground", status === "error" && "text-destructive")}
    >
      {map.icon}
      {/* Icon only on phones; the full text is in the tooltip. */}
      <span className="hidden sm:inline">{map.text}</span>
    </span>
  );
}

/** Top-bar link, same look as the Admin link. Client-side navigation, real href for new tabs. */
function NavLink({ href, active, children }: { href: string; active: boolean; children: React.ReactNode }) {
  return (
    <Button
      variant="ghost"
      size="sm"
      asChild
      // Phones: the links share the second header row evenly.
      className={cn("flex-1 sm:flex-none", active ? "bg-muted text-foreground" : "text-muted-foreground")}
    >
      <a
        href={href}
        aria-current={active ? "page" : undefined}
        onClick={(e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
          e.preventDefault();
          navigate(href);
        }}
      >
        {children}
      </a>
    </Button>
  );
}

/** App shell: header with the Personal / Team / Admin links. */
export function HalfnarpPage({ section }: { section: Section }) {
  const { config, status, me } = useHalfnarp();
  const [codeOpen, setCodeOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);

  // The admin link only shows for a browser with a valid admin cookie (checked server-side).
  useEffect(() => {
    api
      .session()
      .then((s) => setIsAdmin(s.admin))
      .catch(() => {});
  }, []);

  return (
    <div className="flex min-h-svh flex-col">
      <header data-app-header className="sticky top-0 z-30 border-b bg-background/90 backdrop-blur">
        {/* Below lg (phones, tablets): logo + actions on the first row, Personal/Team/Admin as a second row. One row only fits from lg. */}
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2 lg:flex-nowrap lg:gap-x-4 lg:py-3">
          <span className="font-mono text-lg font-bold tracking-tight whitespace-nowrap">
            CCC <span className="text-primary">Planner</span>
          </span>
          <Badge variant="outline" className="h-6 px-1.5 font-mono text-sm font-semibold sm:h-7 sm:px-2 sm:text-base">
            {config.eventName}
          </Badge>
          <nav className="order-last flex w-full items-center gap-1 lg:order-none lg:w-auto">
            <NavLink href="/" active={section === "personal"}>
              Personal
            </NavLink>
            <NavLink href="/team" active={section === "team"}>
              Team
            </NavLink>
            {isAdmin && (
              <NavLink href="/admin" active={section === "admin"}>
                Admin
              </NavLink>
            )}
          </nav>
          {/* basis-0 + grow: on phones the name truncates first; the min width wraps the group to its own row (instead of overlapping the logo) when even that does not fit. */}
          {me && (
            <div className="ml-auto flex min-w-[6.5rem] flex-1 basis-0 items-center justify-end gap-2 lg:flex-none lg:basis-auto lg:gap-3">
              <StatusText status={status} />
              <Button variant="outline" size="sm" onClick={() => setShareOpen(true)} title="Sharing" aria-label="Sharing">
                <Share2 /> <span className="hidden sm:inline">Sharing</span>
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="min-w-0"
                onClick={() => setCodeOpen(true)}
                title="Your login code, for other devices"
              >
                <KeyRound className="hidden sm:block" /> <span className="block max-w-28 min-w-0 truncate sm:max-w-48">{me.name}</span>
              </Button>
            </div>
          )}
        </div>
      </header>

      {section === "personal" ? <PersonalView /> : section === "team" ? <TeamView /> : <AdminDashboard />}

      {me && <ShareDialog open={shareOpen} onOpenChange={setShareOpen} />}
      {me && (
        <LoginCodeDialog
          code={me.login_code}
          title="Your login code"
          description="Use it to log in on your phone or another browser. Your picks are the same everywhere. Keep it to yourself: anyone with it can change your picks."
          open={codeOpen}
          onOpenChange={setCodeOpen}
          footer={
            <div className="grid grid-cols-2 gap-2">
              <Button
                variant="ghost"
                size="sm"
                className="text-muted-foreground"
                onClick={async () => {
                  await api.logout();
                  window.location.assign("/");
                }}
              >
                <LogOut /> Log out here
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="text-muted-foreground"
                title="Ends your session on every phone and browser, e.g. after losing a device"
                onClick={async () => {
                  if (!confirm("Log out on all your devices? You'll need your login code again everywhere.")) return;
                  await api.logoutAll();
                  window.location.assign("/");
                }}
              >
                <LogOut /> Log out everywhere
              </Button>
            </div>
          }
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------- personal

function PersonalView() {
  const { config, talks, tracks, trackByKey, talkByKey, selection, toggle, favourites, toggleFavourite, me } = useHalfnarp();
  const f = useTalkFilters({ showUnselected: true, preference: "showUnselected" });
  const [openKey, setOpenKey] = useOpenTalk();
  const openTalk = openKey ? talkByKey.get(openKey) : undefined;
  const isSelected = useCallback((t: Talk) => selection.has(t.key), [selection]);
  const visible = useFilteredTalks(f, isSelected);
  const roomNames = useMemo(() => new Map(talks.filter((t) => t.roomKey).map((t) => [t.roomKey!, t.roomName ?? t.roomKey!])), [talks]);

  const picked = useMemo(() => talks.filter((t) => selection.has(t.key)), [talks, selection]);
  const conflicts = useMemo(() => dayConflicts(picked), [picked]);
  // Picks that clash with a favourite: faded in the grid, since they're the ones to drop.
  const losers = useMemo(() => clashLosers(conflicts, favourites), [conflicts, favourites]);

  /** Drop the unstarred talks of these clashes, keeping the favourites. */
  const keepFavourites = useCallback(
    (list: TalkConflict[]) => {
      const drop = new Set<string>();
      for (const c of list) {
        if (!c.talks.some((t) => favourites.has(t.key))) continue;
        for (const t of c.talks) if (!favourites.has(t.key)) drop.add(t.key);
      }
      for (const key of drop) toggle(key);
    },
    [favourites, toggle],
  );

  return (
    <>
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6">
        <section className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div className="max-w-2xl space-y-1">
            <h1 className="text-2xl font-bold tracking-tight">Your talks</h1>
            <p className="text-muted-foreground">Select the talks you want to see. Picks save automatically and show up in Team.</p>
            {selection.size > 0 && (
              <p className="flex items-center gap-2 text-xs text-muted-foreground">
                <span>
                  {selection.size} {selection.size === 1 ? "pick" : "picks"}
                  {favourites.size > 0 && ` · ${favourites.size} favourite${favourites.size === 1 ? "" : "s"}`}
                </span>
                {favourites.size === 0 && conflicts.length > 0 && <span>Star the ones you'd keep when picks overlap.</span>}
                {favourites.size > 0 && <Star className="size-3.5 fill-amber-400 text-amber-400" />}
              </p>
            )}
          </div>
          {me && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm">
                  <CalendarSync /> Add to calendar <ChevronDown />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-72">
                <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
                  Live: updates when you change your picks or the Fahrplan changes.
                </DropdownMenuLabel>
                <DropdownMenuItem asChild>
                  <a href={calendarFeedUrl(me.share_hash).replace(/^https?:/, "webcal:")}>
                    <CalendarSync /> Subscribe in calendar app
                  </a>
                </DropdownMenuItem>
                <DropdownMenuItem
                  onSelect={() =>
                    copyToClipboard(calendarFeedUrl(me.share_hash)).then(() =>
                      toast.success("Calendar URL copied", { description: "Google Calendar: Other calendars → From URL." }),
                    )
                  }
                >
                  <Copy /> Copy calendar URL
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </section>

        {!me && (
          <Alert className="mb-6">
            <UserPlus />
            <AlertTitle>You're signed in as admin only</AlertTitle>
            <AlertDescription>
              To pick talks yourself, add yourself as a member in Admin and log in with your login code.
            </AlertDescription>
          </Alert>
        )}

        <TalkFilters f={f} />

        <ConflictList conflicts={conflicts} favourites={favourites} onKeepFavourites={keepFavourites} onOpenTalk={setOpenKey} />

        {f.view === "list" ? (
          <div className="space-y-10">
            {tracks.map((tr) => {
              const inTrack = visible.filter((t) => t.trackKey === tr.key);
              if (inTrack.length === 0) return null;
              const picked = inTrack.filter((t) => selection.has(t.key)).length;
              return (
                <section key={tr.key}>
                  <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold">
                    <Swatch color={tr.color} className="size-3" />
                    {tr.name}
                    <span className="text-sm font-normal text-muted-foreground">
                      {picked > 0 ? `${picked} of ${inTrack.length} picked` : `${inTrack.length} ${inTrack.length === 1 ? "talk" : "talks"}`}
                    </span>
                  </h2>
                  <CardGrid>
                    {inTrack.map((t) => (
                      <TalkCard
                        key={t.key}
                        talk={t}
                        track={tr}
                        selected={selection.has(t.key)}
                        onToggle={me ? () => toggle(t.key) : undefined}
                        favourite={favourites.has(t.key)}
                        onToggleFavourite={me ? () => toggleFavourite(t.key) : undefined}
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
                {!f.showUnselected && selection.size === 0
                  ? "You haven't selected any talks yet. Turn on “Show unselected” to browse them."
                  : "No talks match your filters."}
              </p>
            )}
          </div>
        ) : (
          <ScheduleGrid
            talks={visible.filter((t) => onDay(t, f.day))}
            roomNames={roomNames}
            isFocus={isSelected}
            toolbarEnd={<DayFilter f={f} />}
            highlights={[{ kind: "overlap", on: true }]}
            renderTalk={(t, h) => (
              <ScheduleBlock
                height={h}
                track={trackByKey.get(t.trackKey)}
                time={`${formatTime(t.start!, config.timezone)}–${formatTime(t.end!, config.timezone)}`}
                title={t.title}
                selected={selection.has(t.key)}
                favourite={favourites.has(t.key)}
                dimmed={losers.has(t.key)}
                onClick={() => setOpenKey(t.key)}
              />
            )}
          />
        )}
        {openTalk && (
          <TalkDetailsDialog
            talk={openTalk}
            track={trackByKey.get(openTalk.trackKey)}
            selected={selection.has(openTalk.key)}
            onToggle={me ? () => toggle(openTalk.key) : undefined}
            favourite={favourites.has(openTalk.key)}
            onToggleFavourite={me ? () => toggleFavourite(openTalk.key) : undefined}
            meta={<TalkWhen talk={openTalk} />}
            open
            onOpenChange={(o) => !o && setOpenKey(null)}
          />
        )}
      </main>

    </>
  );
}
