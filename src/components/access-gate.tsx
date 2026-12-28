import { KeyRound, Loader2, Lock } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api";
import { LOGGED_OUT, refreshSession, setSession } from "@/lib/session";

type State =
  | { kind: "checking" }
  | { kind: "locked"; error?: string }
  | { kind: "open" }
  /** A login link was opened while already logged in as someone else: ask first. */
  | { kind: "switch"; code: string; current: string };

/** /invite/CODE; /login/CODE still works for links sent before the rename. */
const LOGIN_PATH = /^\/(?:invite|login)\/([^/]+)\/?$/;

/**
 * Members-only. Without a session this shows the login-code screen; nothing behind it
 * (talk list, picks, team) is requested until the server says you're in.
 * `/invite/CODE` links log in directly.
 */
export function AccessGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>({ kind: "checking" });
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const check = async () => {
      const link = window.location.pathname.match(LOGIN_PATH);
      if (link) {
        window.history.replaceState(null, "", "/");
        const code = decodeURIComponent(link[1]);
        // Someone could send you *their* login link; don't silently switch accounts.
        const before = await api.session().catch(() => null);
        if (before?.member && before.name) return setState({ kind: "switch", code, current: before.name });
        try {
          await api.login(code);
        } catch (err) {
          return setState({ kind: "locked", error: err instanceof Error ? err.message : String(err) });
        }
      }
      const session = await refreshSession();
      setState(session.member || session.admin ? { kind: "open" } : { kind: "locked" });
    };
    void check();
    const onUnauthorized = () => {
      setSession(LOGGED_OUT);
      setState({ kind: "locked", error: "You've been logged out. Enter your login code again." });
    };
    window.addEventListener("halfnarp:unauthorized", onUnauthorized);
    return () => window.removeEventListener("halfnarp:unauthorized", onUnauthorized);
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.login(code);
      window.location.reload();
    } catch (err) {
      setState({ kind: "locked", error: err instanceof Error ? err.message : String(err) });
      setBusy(false);
    }
  };

  if (state.kind === "open") return <>{children}</>;
  if (state.kind === "switch")
    return (
      <div className="flex min-h-svh items-center justify-center p-4">
        <Card className="w-full max-w-md">
          <CardHeader>
            <CardTitle className="text-xl">Switch account?</CardTitle>
            <CardDescription>
              You're logged in as <b className="text-foreground">{state.current}</b>. This link logs you in as someone
              else, and your picks would go to their account from then on.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap justify-end gap-2">
            <Button variant="outline" onClick={() => setState({ kind: "open" })}>
              Stay {state.current}
            </Button>
            <Button
              onClick={async () => {
                try {
                  await api.login(state.code);
                  window.location.reload();
                } catch (err) {
                  setState({ kind: "locked", error: err instanceof Error ? err.message : String(err) });
                }
              }}
            >
              Switch account
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  if (state.kind === "checking")
    return (
      <div className="flex min-h-svh items-center justify-center">
        <Loader2 className="animate-spin text-muted-foreground" />
      </div>
    );

  return (
    <div className="flex min-h-svh items-center justify-center p-4">
      <Card className="w-full max-w-md">
        <CardHeader>
          <div className="mb-2 flex size-10 items-center justify-center bg-primary text-primary-foreground">
            <Lock className="size-5" />
          </div>
          <CardTitle className="text-xl">Log in to CCC Planner</CardTitle>
          <CardDescription>
            Enter the login code you got from the person running this site. The same code works on all your devices.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {state.error && (
            <Alert variant="destructive">
              <AlertDescription>{state.error}</AlertDescription>
            </Alert>
          )}
          <form className="space-y-2" onSubmit={submit}>
            <Label htmlFor="login-code">Login code</Label>
            <div className="flex gap-2">
              <Input
                id="login-code"
                placeholder="XXXX-XXXX-XXXX-XXXX"
                className="font-mono uppercase"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                autoComplete="one-time-code"
                spellCheck={false}
                autoFocus
              />
              <Button type="submit" disabled={busy || !code.trim()}>
                {busy ? <Loader2 className="animate-spin" /> : <KeyRound />} Log in
              </Button>
            </div>
          </form>
          <p className="text-center text-xs text-muted-foreground">
            Running this site?{" "}
            <a href="/admin" className="underline underline-offset-4 hover:text-foreground">
              Admin sign-in
            </a>
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
