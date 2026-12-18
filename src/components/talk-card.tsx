import type { TeamPerson } from "@shared/types";
import { Check, ExternalLink, Plus, Star } from "lucide-react";
import type { ReactNode } from "react";
import { PersonAvatar, PersonStack } from "@/components/member-avatars";
import { Swatch } from "@/components/multi-select";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Separator } from "@/components/ui/separator";
import { useHalfnarp } from "@/hooks/use-halfnarp";
import { formatDay, formatTime, type Talk, type TrackInfo } from "@/lib/talks";
import { cn } from "@/lib/utils";

interface TalkProps {
  talk: Talk;
  track: TrackInfo | undefined;
  /** Personal view: show the select button. */
  selected?: boolean;
  onToggle?: () => void;
  /** Among my picks, this one is starred: keep it when picks overlap. */
  favourite?: boolean;
  onToggleFavourite?: () => void;
  /** Team view: who is going. */
  people?: TeamPerson[];
  /** Extra line under the speakers, e.g. day/time/room once scheduled. */
  meta?: ReactNode;
}

function TalkBadges({ talk, track }: Pick<TalkProps, "talk" | "track">) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {track && (
        <Badge variant="outline" className="gap-1.5">
          <Swatch color={track.color} />
          {track.name}
        </Badge>
      )}
      {talk.kind === "assembly" && <Badge variant="secondary">Assembly</Badge>}
      {talk.language && (
        <Badge variant="outline" className="font-mono uppercase">
          {talk.language}
        </Badge>
      )}
    </div>
  );
}

function SelectButton({ selected, onToggle, className }: { selected: boolean; onToggle: () => void; className?: string }) {
  return (
    // Same variant (and border) in both states, fixed min width, colors-only transition:
    // switching variants changed the box size and `transition-all` animated it, which looked like a glitch.
    <Button
      size="sm"
      variant="outline"
      aria-pressed={selected}
      onClick={onToggle}
      className={cn(
        "min-w-28 transition-colors",
        selected &&
          "border-primary bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground dark:border-primary dark:bg-primary dark:hover:bg-primary/90",
        className,
      )}
    >
      {selected ? <Check /> : <Plus />}
      {selected ? "Selected" : "Select"}
    </Button>
  );
}

/** Star a pick: when two of my picks overlap, the starred one is the one to keep. */
export function FavouriteButton({ favourite, onToggle, className }: { favourite: boolean; onToggle: () => void; className?: string }) {
  const label = favourite ? "Remove from favourites" : "Favourite (keep this one when your picks overlap)";
  return (
    <Button
      size="sm"
      variant="outline"
      aria-pressed={favourite}
      onClick={onToggle}
      title={label}
      aria-label={label}
      className={cn("px-2", favourite && "border-amber-400/70 dark:border-amber-400/70", className)}
    >
      <Star className={cn("transition-colors", favourite && "fill-amber-400 text-amber-400")} />
    </Button>
  );
}

/** Pages pass `onShowDetails` and render one shared <TalkDetailsDialog> (its talk is kept in the URL). */
export function TalkCard({
  className,
  onShowDetails,
  ...props
}: TalkProps & { className?: string; onShowDetails: () => void }) {
  const { talk, track, selected = false, onToggle, favourite = false, onToggleFavourite, people, meta } = props;

  return (
    <>
      <Card className={cn("gap-3 py-4", selected && "border-primary ring-1 ring-primary", className)}>
        <CardHeader className="gap-2 px-4">
          <TalkBadges talk={talk} track={track} />
          <CardTitle className="text-base leading-snug">{talk.title}</CardTitle>
          {talk.speakers && <CardDescription>{talk.speakers}</CardDescription>}
          {meta}
        </CardHeader>
        <CardFooter className="mt-auto gap-2 px-4">
          <Button size="sm" variant="ghost" className="-ml-2.5" onClick={onShowDetails}>
            Details
          </Button>
          {onToggle && selected && onToggleFavourite && (
            <FavouriteButton favourite={favourite} onToggle={onToggleFavourite} />
          )}
          {onToggle && <SelectButton selected={selected} onToggle={onToggle} className="ml-auto" />}
          {people && (
            <span className="ml-auto flex items-center gap-2" title={people.map((p) => p.name).join(", ")}>
              <span className="text-xs text-muted-foreground tabular-nums">{people.length} going</span>
              <PersonStack people={people} />
            </span>
          )}
        </CardFooter>
      </Card>
    </>
  );
}

/** Full talk details: everything the card truncates, plus who's going in the team view. */
export function TalkDetailsDialog({
  talk,
  track,
  selected = false,
  onToggle,
  favourite = false,
  onToggleFavourite,
  people,
  meta,
  open,
  onOpenChange,
}: TalkProps & { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85svh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader className="gap-3">
          <TalkBadges talk={talk} track={track} />
          <DialogTitle className="text-xl leading-snug">{talk.title}</DialogTitle>
          {talk.speakers && <DialogDescription>{talk.speakers}</DialogDescription>}
          {meta}
        </DialogHeader>
        {talk.abstract ? (
          <p className="text-sm leading-relaxed whitespace-pre-line">{talk.abstract}</p>
        ) : (
          <p className="text-sm text-muted-foreground">No description yet.</p>
        )}
        {talk.url && (
          <a href={talk.url} target="_blank" rel="noreferrer" className="flex w-fit items-center gap-1.5 text-sm text-primary hover:underline">
            <ExternalLink className="size-3.5" /> Open on the hub
          </a>
        )}
        {people && (
          <>
            <Separator />
            <div className="space-y-2">
              <div className="text-sm font-medium">
                {people.length} {people.length === 1 ? "person" : "people"} going
              </div>
              <div className="flex flex-wrap gap-2">
                {people.map((p) => (
                  <Badge key={p.id} variant="secondary" className="gap-1.5 py-0.5 pl-0.5">
                    <PersonAvatar person={p} className="size-5 text-[9px] ring-0" />
                    {p.name}
                    {p.is_me && <span className="text-muted-foreground">(you)</span>}
                  </Badge>
                ))}
              </div>
            </div>
          </>
        )}
        {onToggle && (
          <DialogFooter className="gap-2">
            {selected && onToggleFavourite && <FavouriteButton favourite={favourite} onToggle={onToggleFavourite} />}
            <SelectButton selected={selected} onToggle={onToggle} />
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Card grid used by both pages. */
export function CardGrid({ children }: { children: React.ReactNode }) {
  return <div className="grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-3">{children}</div>;
}

/** "Fri 27 Dec 11:00 · Saal 1" once the Fahrplan has a slot for the talk. */
export function TalkWhen({ talk }: { talk: Talk }) {
  const { config } = useHalfnarp();
  if (!talk.start) return null;
  return (
    <p className="font-mono text-xs text-muted-foreground">
      {formatDay(talk.day!)} {formatTime(talk.start, config.timezone)}
      {talk.location && ` · ${talk.location}`}
    </p>
  );
}
