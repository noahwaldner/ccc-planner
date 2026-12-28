import type { AdminMember, AdminOverview, AppSettings } from "@shared/types";
import { Ban, Check, Copy, Download, Eye, EyeOff, KeyRound, Loader2, Lock, LogOut, MoreHorizontal, Pencil, Plus, RefreshCw, RotateCcw, Trash2, Unlock, X } from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { LoginCodeDialog } from "@/components/login-code-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useHalfnarp } from "@/hooks/use-halfnarp";
import { adminApi, api, ApiError } from "@/lib/api";
import { copyToClipboard, loginLink } from "@/lib/router";
import { useUrlState } from "@/lib/url-state";
import { cn } from "@/lib/utils";

type AdminTab = "members" | "stats" | "overview" | "settings";
const ADMIN_TABS: AdminTab[] = ["members", "stats", "overview", "settings"];
// Charts (recharts) only load when the Stats tab is opened; members never download them.
const AdminStatsPanel = lazy(() => import("@/components/admin-stats").then((m) => ({ default: m.AdminStatsPanel })));

const asTab = (v: AdminTab) => (v === "members" ? null : v);
const toTab = (raw: string | null): AdminTab => ADMIN_TABS.find((t) => t === raw) ?? "members";

const fmtDate = (iso: string | null) =>
  iso ? new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso)) : "–";

function errorText(err: unknown) {
  return err instanceof Error ? err.message : String(err);
}

// ---------------------------------------------------------------- login

function AdminLogin({ onLoggedIn }: { onLoggedIn: () => void }) {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.adminLogin(password);
      onLoggedIn();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-svh items-center justify-center p-4">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>CCC Planner admin</CardTitle>
          <CardDescription>Sign in with the admin password.</CardDescription>
        </CardHeader>
        <CardContent>
          <form className="space-y-3" onSubmit={submit}>
            <Input
              type="password"
              autoComplete="current-password"
              placeholder="Password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoFocus
            />
            {error && <p className="text-sm text-destructive">{error}</p>}
            <Button type="submit" className="w-full" disabled={busy || !password}>
              {busy && <Loader2 className="animate-spin" />} Sign in
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

/**
 * Wraps the whole app. Off /admin it renders children untouched (so the tree stays stable while
 * navigating). On /admin it shows the password form unless this browser is signed in as admin.
 */
export function AdminGate({ active, children }: { active: boolean; children: React.ReactNode }) {
  const [authed, setAuthed] = useState<boolean | null>(null);

  useEffect(() => {
    if (!active || authed !== null) return;
    api
      .session()
      .then((s) => setAuthed(s.admin))
      .catch(() => setAuthed(false));
  }, [active, authed]);

  if (!active) return <>{children}</>;
  if (authed === null)
    return (
      <div className="flex min-h-svh items-center justify-center">
        <Loader2 className="animate-spin text-muted-foreground" />
      </div>
    );
  // Full reload after login so the login gate and session see the new admin cookie.
  if (!authed) return <AdminLogin onLoggedIn={() => window.location.assign("/admin")} />;
  return <>{children}</>;
}

// ---------------------------------------------------------------- dashboard

/** Rendered inside the app shell (top bar with Personal / Team / Admin). */
export function AdminDashboard() {
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [members, setMembers] = useState<AdminMember[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useUrlState<AdminTab>("tab", toTab, asTab);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const [o, m] = await Promise.all([adminApi.overview(), adminApi.members()]);
      setOverview(o);
      setMembers(m);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) window.location.assign("/admin");
      else toast.error(errorText(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const logout = async () => {
    await api.adminLogout();
    window.location.assign("/");
  };

  return (
    <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6">
      <section className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight">Admin</h1>
          <p className="text-muted-foreground">Members, stats, the most wanted talks and settings.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="ghost" size="sm" onClick={() => void reload()} disabled={loading}>
            <RefreshCw className={loading ? "animate-spin" : ""} /> Refresh
          </Button>
          <Button variant="outline" size="sm" onClick={logout}>
            <LogOut /> Sign out of admin
          </Button>
        </div>
      </section>

      {!overview || !members ? (
        <div className="flex justify-center py-24">
          <Loader2 className="animate-spin text-muted-foreground" />
        </div>
      ) : (
        <Tabs value={tab} onValueChange={(v) => setTab(toTab(v))} className="space-y-4">
          {/* Wraps into two rows on narrow screens instead of running off the edge. */}
          <TabsList className="h-auto w-full flex-wrap sm:w-fit">
            <TabsTrigger value="members">Members ({members.length})</TabsTrigger>
            <TabsTrigger value="stats">Stats</TabsTrigger>
            <TabsTrigger value="overview">Most wanted</TabsTrigger>
            <TabsTrigger value="settings">Settings</TabsTrigger>
          </TabsList>
          <TabsContent value="members">
            <Members members={members} onChange={reload} />
          </TabsContent>
          <TabsContent value="overview">
            <Overview overview={overview} />
          </TabsContent>
          <TabsContent value="stats">
            <Suspense fallback={<Loader2 className="mx-auto my-16 animate-spin text-muted-foreground" />}>
              <AdminStatsPanel />
            </Suspense>
          </TabsContent>
          <TabsContent value="settings">
            <SettingsPanel />
          </TabsContent>
        </Tabs>
      )}
    </main>
  );
}

// ---------------------------------------------------------------- settings

function SettingRow({
  id,
  title,
  description,
  checked,
  disabled,
  onChange,
}: {
  id: string;
  title: string;
  description: React.ReactNode;
  checked: boolean;
  disabled: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <div className="flex items-start justify-between gap-6 py-4 first:pt-0 last:pb-0">
      <div className="space-y-1">
        <Label htmlFor={id} className="text-sm">
          {title}
        </Label>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
      <Switch id={id} checked={checked} disabled={disabled} onCheckedChange={onChange} />
    </div>
  );
}

/** What members get to see. Saved immediately; members pick it up when they next load the app. */
function SettingsPanel() {
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    adminApi
      .settings()
      .then(setSettings)
      .catch((err) => toast.error(errorText(err)));
  }, []);

  const save = async (patch: Partial<AppSettings>) => {
    if (!settings) return;
    const previous = settings;
    setSettings({ ...settings, ...patch });
    setSaving(true);
    try {
      setSettings(await adminApi.saveSettings(patch));
      toast.success("Settings saved");
    } catch (err) {
      setSettings(previous);
      toast.error(errorText(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Settings</CardTitle>
        <CardDescription>What members see in the Sharing dialog. Changes apply the next time they open the app.</CardDescription>
      </CardHeader>
      <CardContent>
        {!settings ? (
          <Loader2 className="animate-spin text-muted-foreground" />
        ) : (
          <div className="divide-y">
            <SettingRow
              id="setting-team-toggle"
              title="Members can hide their picks from the team"
              description={
                <>
                  Shows the "Share my picks with the team" switch. When off, members can't change it; whoever is
                  hidden stays hidden. You can always switch it per member in Members.
                </>
              }
              checked={settings.teamVisibilityToggle}
              disabled={saving}
              onChange={(v) => save({ teamVisibilityToggle: v })}
            />
            <SettingRow
              id="setting-halfnarp-link"
              title={'Show "Open in official halfnarp"'}
              description={
                <>
                  Lets members create a link on halfnarp.events.ccc.de. That sends their picks to the official halfnarp,
                  where they also count for planning the Fahrplan. Importing from halfnarp works either way.
                </>
              }
              checked={settings.halfnarpLink}
              disabled={saving}
              onChange={(v) => save({ halfnarpLink: v })}
            />
          </div>
        )}
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------- most wanted

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <Card className="gap-1 py-4">
      <CardContent className="px-4">
        <div className="text-sm text-muted-foreground">{label}</div>
        <div className="text-3xl font-semibold tabular-nums">{value.toLocaleString()}</div>
      </CardContent>
    </Card>
  );
}

function Overview({ overview }: { overview: AdminOverview }) {
  const { talkByKey, trackByKey } = useHalfnarp();
  const { counts, topTalks } = overview;
  const max = topTalks[0]?.votes ?? 1;
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-3 gap-3">
        <Stat label="Members" value={counts.members} />
        <Stat label="Active" value={counts.active} />
        <Stat label="Votes cast" value={counts.votes} />
      </div>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-4">
          <div>
            <CardTitle>Most wanted talks</CardTitle>
            <CardDescription>Votes from your members.</CardDescription>
          </div>
          <Button variant="outline" size="sm" asChild>
            <a href="/api/admin/export.csv" download>
              <Download /> Export CSV
            </a>
          </Button>
        </CardHeader>
        <CardContent className="px-2 sm:px-6">
          {topTalks.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">No votes yet.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-8 sm:w-12">#</TableHead>
                  <TableHead>Talk</TableHead>
                  <TableHead className="w-1/3">Votes</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {topTalks.slice(0, 50).map((t, i) => {
                  const talk = talkByKey.get(t.talk_id);
                  const track = talk ? trackByKey.get(talk.trackKey) : undefined;
                  return (
                    <TableRow key={t.talk_id}>
                      <TableCell className="text-muted-foreground tabular-nums">{i + 1}</TableCell>
                      <TableCell className="whitespace-normal">
                        <div className="font-medium">{talk?.title ?? <span className="font-mono">{t.talk_id}</span>}</div>
                        {track && <div className="text-xs text-muted-foreground">{track.name}</div>}
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <div className="h-2 bg-primary" style={{ width: `${(t.votes / max) * 100}%` }} />
                          <span className="text-sm tabular-nums">{t.votes}</span>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------- members

function Members({ members, onChange }: { members: AdminMember[]; onChange: () => Promise<void> }) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  /** Code shown in the dialog: after adding a member, issuing a new code, or clicking the key icon. */
  const [shown, setShown] = useState<{ name: string; code: string; isNew: boolean } | null>(null);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await adminApi.addMember(name.trim());
      setShown({ name: res.name, code: res.login_code, isNew: true });
      await copyToClipboard(loginLink(res.login_code)).catch(() => {});
      toast.success(`${res.name} added. Login link copied.`);
      setName("");
      await onChange();
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const act = async (fn: () => Promise<unknown>, done: string) => {
    try {
      await fn();
      toast.success(done);
      await onChange();
    } catch (err) {
      toast.error(errorText(err));
    }
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Add a member</CardTitle>
          <CardDescription>
            Each member gets a login code that works on all their devices. Their name is shown to the team.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <form className="flex flex-col gap-3 sm:flex-row sm:items-end" onSubmit={add}>
            <div className="flex-1 space-y-1.5">
              <Label htmlFor="member-name">Name</Label>
              <Input id="member-name" placeholder="e.g. Alex" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
            </div>
            <Button type="submit" disabled={busy || !name.trim()}>
              {busy ? <Loader2 className="animate-spin" /> : <Plus />} Add
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="px-2 sm:px-6">
          {members.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">No members yet. Add one above.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead className="text-right">
                    <span className="sm:hidden">#</span>
                    <span className="hidden sm:inline">Picks</span>
                  </TableHead>
                  <TableHead className="hidden sm:table-cell">Status</TableHead>
                  <TableHead className="hidden sm:table-cell">Last login</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {members.map((m) => (
                  <TableRow key={m.id}>
                    <TableCell className="font-medium whitespace-normal">
                      <EditableName member={m} onSaved={onChange} />
                      {/* On phones the Status column is hidden; show it under the name. */}
                      <MemberStatus member={m} className="mt-1 sm:hidden" />
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{m.picks}</TableCell>
                    <TableCell className="hidden sm:table-cell">
                      <MemberStatus member={m} />
                    </TableCell>
                    <TableCell className="hidden text-sm text-muted-foreground sm:table-cell">{fmtDate(m.last_login_at)}</TableCell>
                    <TableCell>
                      <MemberActions
                        actions={[
                          {
                            label: "Show login code",
                            icon: <KeyRound />,
                            onClick: () => setShown({ name: m.name, code: m.login_code, isNew: false }),
                          },
                          {
                            label: "Copy login link",
                            icon: <Copy />,
                            onClick: () => copyToClipboard(loginLink(m.login_code)).then(() => toast.success("Login link copied")),
                          },
                          {
                            label: "New login code",
                            hint: "logs out all their devices",
                            icon: <RotateCcw />,
                            onClick: () => {
                              if (!confirm(`Give ${m.name} a new login code? Their old code stops working and all their devices are logged out.`)) return;
                              void act(async () => {
                                const res = await adminApi.newCode(m.id);
                                setShown({ name: m.name, code: res.login_code, isNew: true });
                              }, "New login code created");
                            },
                          },
                          m.share_with_team
                            ? {
                                label: "Hide from team",
                                hint: "their picks disappear from Team",
                                icon: <EyeOff />,
                                onClick: () => act(() => adminApi.updateMember(m.id, { share_with_team: false }), `${m.name} is hidden from the team`),
                              }
                            : {
                                label: "Show in team",
                                icon: <Eye />,
                                onClick: () => act(() => adminApi.updateMember(m.id, { share_with_team: true }), `${m.name} is visible to the team again`),
                              },
                          m.paywall
                            ? {
                                label: "Turn paywall off",
                                hint: "removes their popup",
                                icon: <Unlock />,
                                onClick: () => act(() => adminApi.updateMember(m.id, { paywall: false }), `Paywall off for ${m.name}`),
                              }
                            : {
                                label: "Turn paywall on",
                                hint: "blocks the app with a popup",
                                icon: <Lock />,
                                onClick: () => act(() => adminApi.updateMember(m.id, { paywall: true }), `Paywall on for ${m.name}`),
                              },
                          m.revoked_at
                            ? {
                                label: "Unblock",
                                icon: <Check />,
                                onClick: () => act(() => adminApi.updateMember(m.id, { revoked: false }), `${m.name} unblocked`),
                              }
                            : {
                                label: "Block",
                                hint: "logs them out, keeps their picks",
                                icon: <Ban />,
                                onClick: () => act(() => adminApi.updateMember(m.id, { revoked: true }), `${m.name} blocked`),
                              },
                          {
                            label: "Delete",
                            hint: "member and their picks",
                            icon: <Trash2 />,
                            destructive: true,
                            onClick: () => {
                              if (confirm(`Delete ${m.name} and their ${m.picks} picks?`))
                                void act(() => adminApi.deleteMember(m.id), `${m.name} deleted`);
                            },
                          },
                        ]}
                      />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
      {shown && (
        <LoginCodeDialog
          code={shown.code}
          title={shown.isNew ? `New login code for ${shown.name}` : `Login code for ${shown.name}`}
          description={`Send ${shown.name} the link, or let them scan the QR code. It works on all their devices.`}
          open
          onOpenChange={(o) => !o && setShown(null)}
        />
      )}
    </div>
  );
}

function MemberStatus({ member, className }: { member: AdminMember; className?: string }) {
  return (
    <div className={cn("flex flex-wrap gap-1", className)}>
      {member.revoked_at ? <Badge variant="destructive">Blocked</Badge> : <Badge>Active</Badge>}
      {member.paywall && (
        <Badge variant="destructive" title="Sees the paywall popup until you turn it off">
          Paywall 🧉
        </Badge>
      )}
      {!member.share_with_team && (
        <Badge variant="outline" title="Hides their picks from the Team view">
          Hidden
        </Badge>
      )}
    </div>
  );
}

interface MemberAction {
  label: string;
  hint?: string;
  icon: React.ReactNode;
  destructive?: boolean;
  onClick: () => void;
}

/** Icon buttons on wider screens, one "⋯" menu on phones. */
function MemberActions({ actions }: { actions: MemberAction[] }) {
  return (
    <>
      <div className="hidden justify-end gap-1 sm:flex">
        {actions.map((a) => (
          <Button
            key={a.label}
            size="icon"
            variant="ghost"
            title={a.hint ? `${a.label} (${a.hint})` : a.label}
            className={cn(a.destructive && "text-destructive hover:text-destructive")}
            onClick={a.onClick}
          >
            {a.icon}
          </Button>
        ))}
      </div>
      <div className="flex justify-end sm:hidden">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="icon" variant="ghost" aria-label="Actions">
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {actions.map((a) => (
              <DropdownMenuItem key={a.label} variant={a.destructive ? "destructive" : "default"} onSelect={a.onClick}>
                {a.icon} {a.label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </>
  );
}

/** Only the admin can rename members. Names stay unique (the server answers 409 otherwise). */
function EditableName({ member, onSaved }: { member: AdminMember; onSaved: () => Promise<void> }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(member.name);
  const [busy, setBusy] = useState(false);

  if (!editing)
    return (
      <div className="group flex items-center gap-1">
        <span className="min-w-0 wrap-anywhere">{member.name}</span>
        <Button
          size="icon"
          variant="ghost"
          className="size-7 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
          title="Rename"
          onClick={() => {
            setDraft(member.name);
            setEditing(true);
          }}
        >
          <Pencil />
        </Button>
      </div>
    );

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim() || draft.trim() === member.name) return setEditing(false);
    setBusy(true);
    try {
      await adminApi.updateMember(member.id, { name: draft.trim() });
      toast.success(`Renamed to ${draft.trim()}`);
      setEditing(false);
      await onSaved();
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="flex items-center gap-1" onSubmit={save}>
      <Input
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => e.key === "Escape" && setEditing(false)}
        maxLength={60}
        className="h-8 w-44"
        autoFocus
      />
      <Button size="icon" variant="ghost" className="size-8" type="submit" disabled={busy || !draft.trim()} title="Save">
        {busy ? <Loader2 className="animate-spin" /> : <Check />}
      </Button>
      <Button size="icon" variant="ghost" className="size-8" type="button" onClick={() => setEditing(false)} title="Cancel">
        <X />
      </Button>
    </form>
  );
}
