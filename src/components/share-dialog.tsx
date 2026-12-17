import { Check, Copy, Download, ExternalLink, Loader2, Share2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import { useHalfnarp } from "@/hooks/use-halfnarp";
import { api } from "@/lib/api";
import { copyToClipboard } from "@/lib/router";

const HALFNARP_SITE = "https://halfnarp.events.ccc.de";
const HASH_RE = /[0-9a-f]{64}/i;

export const shareLink = (hash: string) => `${window.location.origin}/share/${hash}`;
export const halfnarpLink = (hash: string) => `${HALFNARP_SITE}/#${hash}`;

/** Read-only text field with copy (and optional extra) buttons. */
function LinkField({ id, label, value, children }: { id: string; label: string; value: string; children?: ReactNode }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <div className="flex gap-2">
        <Input id={id} value={value} readOnly onFocus={(e) => e.currentTarget.select()} className="font-mono text-xs" />
        <Button
          variant="outline"
          size="icon"
          title="Copy to clipboard"
          onClick={() =>
            copyToClipboard(value).then(() => {
              setCopied(true);
              toast.success("Copied");
              setTimeout(() => setCopied(false), 1500);
            })
          }
        >
          {copied ? <Check /> : <Copy />}
        </Button>
        {children}
      </div>
    </div>
  );
}

/**
 * Accepts a halfnarp share link ("https://halfnarp.events.ccc.de/#<hash>"), a bare hash, or one of our
 * own /share/<hash> links, and returns where to load the picks from.
 */
function parseImport(input: string): { source: "halfnarp" | "planner"; hash: string } | null {
  const hash = input.match(HASH_RE)?.[0].toLowerCase();
  if (!hash) return null;
  return { source: input.includes("/share/") ? "planner" : "halfnarp", hash };
}

export function ShareDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { me, updateMe, selection, talkByKey, replaceSelection } = useHalfnarp();
  const [creating, setCreating] = useState(false);
  const [savingTeam, setSavingTeam] = useState(false);
  const [importText, setImportText] = useState("");
  const [importing, setImporting] = useState(false);
  /** Picks waiting for the "this will overwrite" confirmation. */
  const [pending, setPending] = useState<{ keys: string[]; lost: number } | null>(null);

  if (!me) return null;

  const toggleTeam = async (share: boolean) => {
    setSavingTeam(true);
    updateMe({ share_with_team: share }); // instant; reverted below if saving fails
    try {
      await api.updateMe({ share_with_team: share });
      toast.success(share ? "Your picks are visible to the team" : "Your picks are hidden from the team");
    } catch (err) {
      updateMe({ share_with_team: !share });
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingTeam(false);
    }
  };

  const createHalfnarp = async () => {
    setCreating(true);
    try {
      const { halfnarp_hash } = await api.createHalfnarpLink();
      updateMe({ halfnarp_hash });
      toast.success("Your picks are now on the official halfnarp");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setCreating(false);
    }
  };

  const apply = (keys: string[]) => {
    replaceSelection(keys);
    setPending(null);
    setImportText("");
    toast.success(`Imported ${keys.length} ${keys.length === 1 ? "talk" : "talks"}`);
    onOpenChange(false);
  };

  const startImport = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseImport(importText);
    if (!parsed) return toast.error("Paste a halfnarp link like https://halfnarp.events.ccc.de/#… or its hash.");
    setImporting(true);
    try {
      const { talk_ids } =
        parsed.source === "planner" ? await api.shared(parsed.hash) : await api.halfnarpPicks(parsed.hash);
      // Only talks that are in the current talk list.
      const keys = talk_ids.map(String).filter((k) => talkByKey.has(k));
      if (keys.length === 0) return toast.error("That selection has no talks from this year's list.");
      const imported = new Set(keys);
      const lost = [...selection].filter((k) => !imported.has(k)).length;
      if (lost === 0) apply(keys);
      else setPending({ keys, lost });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setImporting(false);
    }
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Sharing</DialogTitle>
            <DialogDescription>Share your picks, or bring in a selection you made on halfnarp.</DialogDescription>
          </DialogHeader>

          <div className="space-y-5">
            {me.settings.teamVisibilityToggle && (
              <>
                <div className="flex items-start justify-between gap-4">
                  <div className="space-y-1">
                    <Label htmlFor="share-team">Share my picks with the team</Label>
                    <p className="text-xs text-muted-foreground">
                      {me.share_with_team
                        ? "Your team sees which talks you're going to in Team."
                        : "Hidden: you don't appear in Team, not even in the people filter."}
                    </p>
                  </div>
                  <Switch id="share-team" checked={me.share_with_team} onCheckedChange={toggleTeam} disabled={savingTeam} />
                </div>

                <Separator />
              </>
            )}

            <LinkField id="share-link" label="Share link" value={shareLink(me.share_hash)} />
            <p className="-mt-3 text-xs text-muted-foreground">
              Anyone with this link can see your picks (read-only), no login needed.
            </p>

            {!me.settings.halfnarpLink ? null : me.halfnarp_hash ? (
              <>
                <LinkField id="halfnarp-link" label="Open in official halfnarp" value={halfnarpLink(me.halfnarp_hash)}>
                  <Button variant="outline" size="icon" asChild title="Open halfnarp">
                    <a href={halfnarpLink(me.halfnarp_hash)} target="_blank" rel="noreferrer">
                      <ExternalLink />
                    </a>
                  </Button>
                </LinkField>
                <p className="-mt-3 text-xs text-muted-foreground">
                  Your picks are on halfnarp.events.ccc.de and stay in sync when you change them.
                </p>
              </>
            ) : (
              <div className="space-y-1.5">
                <Label>Open in official halfnarp</Label>
                <p className="text-xs text-muted-foreground">
                  Sends your {selection.size} picks to halfnarp.events.ccc.de, where they also count for planning the
                  Fahrplan. After that they stay in sync automatically.
                </p>
                <Button variant="outline" onClick={createHalfnarp} disabled={creating}>
                  {creating ? <Loader2 className="animate-spin" /> : <Share2 />} Create halfnarp link
                </Button>
              </div>
            )}

            <Separator />

            <form className="space-y-1.5" onSubmit={startImport}>
              <Label htmlFor="import">Import from halfnarp</Label>
              <div className="flex gap-2">
                <Input
                  id="import"
                  placeholder="https://halfnarp.events.ccc.de/#…"
                  value={importText}
                  onChange={(e) => setImportText(e.target.value)}
                  className="font-mono text-xs"
                  autoComplete="off"
                  spellCheck={false}
                />
                <Button type="submit" variant="secondary" disabled={importing || !importText.trim()}>
                  {importing ? <Loader2 className="animate-spin" /> : <Download />} Import
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">Replaces your current picks with that selection.</p>
            </form>
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog open={pending !== null} onOpenChange={(o) => !o && setPending(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Overwrite your current selection?</AlertDialogTitle>
            <AlertDialogDescription>
              {pending?.lost} selected {pending?.lost === 1 ? "talk" : "talks"} will be lost. Your picks will be replaced
              by the {pending?.keys.length} {pending?.keys.length === 1 ? "talk" : "talks"} from halfnarp.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => pending && apply(pending.keys)}
            >
              Overwrite
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
