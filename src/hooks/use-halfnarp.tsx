import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { AppConfig, HalfnarpTalk, Me, PreferenceKey, Preferences, TalkId } from "@shared/types";
import { api, ApiError } from "@/lib/api";
import { buildTracks, normalizeTalks, type Talk, type TrackInfo } from "@/lib/talks";

export type SyncStatus = "saving" | "saved" | "error";

interface HalfnarpContextValue {
  config: AppConfig;
  talks: Talk[];
  talkByKey: Map<string, Talk>;
  tracks: TrackInfo[];
  trackByKey: Map<string, TrackInfo>;
  /** The logged-in member; null when only signed in as admin (or not logged in, on /share). */
  me: Me | null;
  updateMe: (patch: Partial<Me>) => void;
  selection: Set<string>;
  toggle: (key: string) => void;
  /** Replace the whole selection (imports). Saved like any other change. */
  replaceSelection: (keys: string[]) => void;
  /** Among my picks, the ones I starred as must-see. Always a subset of `selection`. */
  favourites: Set<string>;
  /** Star or unstar a picked talk; unpicked talks can't be favourites, so this only applies to one. */
  toggleFavourite: (key: string) => void;
  status: SyncStatus;
  /** My view settings (empty when not logged in as a member). */
  preferences: Preferences;
  /** Change one view setting; applied right away and saved to my account in the background. */
  setPreference: (key: PreferenceKey, value: boolean) => void;
}

const HalfnarpContext = createContext<HalfnarpContextValue | null>(null);

export function useHalfnarp() {
  const ctx = useContext(HalfnarpContext);
  if (!ctx) throw new Error("useHalfnarp must be used inside <HalfnarpProvider>");
  return ctx;
}

export type LoadState =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "ready"; config: AppConfig; raw: HalfnarpTalk[]; me: Me | null };

export function HalfnarpProvider({ children, fallback }: { children: ReactNode; fallback: (s: LoadState) => ReactNode }) {
  const [load, setLoad] = useState<LoadState>({ kind: "loading" });

  useEffect(() => {
    Promise.all([
      api.config(),
      api.talks(),
      // 403 = admin only, 401 = not logged in (public /share pages): no "me", nothing to pick.
      api.me().catch((err) => (err instanceof ApiError && (err.status === 401 || err.status === 403) ? null : Promise.reject(err))),
    ])
      .then(([config, raw, me]) => setLoad({ kind: "ready", config, raw, me }))
      .catch((err: unknown) => setLoad({ kind: "error", message: err instanceof Error ? err.message : String(err) }));
  }, []);

  if (load.kind !== "ready") return <>{fallback(load)}</>;
  return (
    <Session config={load.config} raw={load.raw} me={load.me}>
      {children}
    </Session>
  );
}

interface Local {
  selection: string[];
  /** The starred subset of `selection`. */
  favourites: string[];
  /** True while there are changes the server hasn't seen yet (survives reloads/offline). */
  dirty: boolean;
}

function storageKey(config: AppConfig, me: Me) {
  return `halfnarp:${config.eventName}:${me.id}`;
}

function sameSet(a: Iterable<string>, b: Iterable<string>) {
  const sa = new Set(a);
  const sb = new Set(b);
  return sa.size === sb.size && [...sa].every((x) => sb.has(x));
}

function Session({ config, raw, me: initialMe, children }: { config: AppConfig; raw: HalfnarpTalk[]; me: Me | null; children: ReactNode }) {
  const [me, setMe] = useState(initialMe);
  const updateMe = useCallback((patch: Partial<Me>) => setMe((m) => (m ? { ...m, ...patch } : m)), []);
  const talks = useMemo(() => normalizeTalks(raw, config), [raw, config]);
  const talkByKey = useMemo(() => new Map(talks.map((t) => [t.key, t])), [talks]);
  const tracks = useMemo(() => buildTracks(talks, raw, config), [talks, raw, config]);
  const trackByKey = useMemo(() => new Map(tracks.map((t) => [t.key, t])), [tracks]);

  // Server copy by default; a local copy only wins if it has edits the server hasn't seen.
  const [local, setLocal] = useState<Local>(() => {
    const server: Local = {
      selection: (me?.talk_ids ?? []).map(String),
      favourites: (me?.favourite_ids ?? []).map(String),
      dirty: false,
    };
    if (!me) return server;
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey(config, me)) ?? "null") as Partial<Local> | null;
      // A copy from before favourites existed has no `favourites` key.
      return saved?.dirty ? { selection: saved.selection ?? [], favourites: saved.favourites ?? [], dirty: true } : server;
    } catch {
      return server;
    }
  });
  const [status, setStatus] = useState<SyncStatus>(local.dirty ? "saving" : "saved");
  const localRef = useRef(local);
  localRef.current = local;

  useEffect(() => {
    if (!me) return;
    try {
      localStorage.setItem(storageKey(config, me), JSON.stringify(local));
    } catch {
      // storage disabled; the server copy still has it
    }
  }, [local, config, me]);

  const toRawIds = useCallback((keys: Iterable<string>): TalkId[] => [...keys].map((k) => talkByKey.get(k)?.rawId ?? k), [talkByKey]);

  const toggle = useCallback(
    (key: string) => {
      if (!me) return;
      setLocal((s) => {
        const next = new Set(s.selection);
        const favourites = new Set(s.favourites);
        if (next.has(key)) {
          next.delete(key);
          // A star without a pick makes no sense: unpicking a favourite drops the star too.
          favourites.delete(key);
        } else next.add(key);
        return { selection: [...next], favourites: [...favourites], dirty: true };
      });
    },
    [me],
  );

  /** Star or unstar one of my picks. */
  const toggleFavourite = useCallback(
    (key: string) => {
      if (!me) return;
      setLocal((s) => {
        if (!s.selection.includes(key)) return s;
        const favourites = new Set(s.favourites);
        if (favourites.has(key)) favourites.delete(key);
        else favourites.add(key);
        return { ...s, favourites: [...favourites], dirty: true };
      });
    },
    [me],
  );

  // Autosave (debounced). Picks and stars go in one PUT, so the server never sees a star without a pick.
  useEffect(() => {
    if (!me || !local.dirty) return;
    setStatus("saving");
    const handle = setTimeout(async () => {
      const snapshot = localRef.current;
      try {
        const saved = await api.savePicks(toRawIds(snapshot.selection), toRawIds(snapshot.favourites));
        const selection = saved.talk_ids.map(String);
        const favourites = saved.favourite_ids.map(String);
        // The server drops talks that don't exist (anymore) and stars that aren't picked; mirror that
        // if nothing changed meanwhile.
        setLocal((s) => {
          if (s.selection !== snapshot.selection || s.favourites !== snapshot.favourites) return s;
          return {
            selection: selection.length === snapshot.selection.length ? s.selection : selection,
            favourites: favourites.length === snapshot.favourites.length ? s.favourites : favourites,
            dirty: false,
          };
        });
        setStatus("saved");
      } catch {
        setStatus("error");
      }
    }, 700);
    return () => clearTimeout(handle);
  }, [me, local.dirty, local.selection, local.favourites, toRawIds]);

  // Pick up changes made on another device whenever this tab comes back into focus.
  useEffect(() => {
    if (!me) return;
    const pull = async () => {
      if (document.visibilityState !== "visible" || localRef.current.dirty) return;
      try {
        const fresh = await api.me();
        const remote = {
          selection: fresh.talk_ids.map(String),
          favourites: (fresh.favourite_ids ?? []).map(String),
        };
        const cur = localRef.current;
        if (!cur.dirty && (!sameSet(remote.selection, cur.selection) || !sameSet(remote.favourites, cur.favourites))) {
          setLocal({ ...remote, dirty: false });
        }
      } catch {
        // offline or logged out; the 401 handler takes care of the latter
      }
    };
    document.addEventListener("visibilitychange", pull);
    window.addEventListener("focus", pull);
    return () => {
      document.removeEventListener("visibilitychange", pull);
      window.removeEventListener("focus", pull);
    };
  }, [me]);

  const replaceSelection = useCallback(
    (keys: string[]) => {
      if (!me) return;
      setLocal((s) => {
        const selection = [...new Set(keys)];
        const picked = new Set(selection);
        // Stars only survive on talks that are still picked.
        return { selection, favourites: s.favourites.filter((k) => picked.has(k)), dirty: true };
      });
    },
    [me],
  );

  const selection = useMemo(() => new Set(local.selection), [local.selection]);
  const favourites = useMemo(() => new Set(local.favourites), [local.favourites]);

  const [preferences, setPreferences] = useState<Preferences>(() => me?.preferences ?? {});
  const hasMe = me !== null;
  const setPreference = useCallback(
    (key: PreferenceKey, value: boolean) => {
      setPreferences((p) => (p[key] === value ? p : { ...p, [key]: value }));
      // Best effort: if it fails, the setting still applies here and is just not remembered.
      if (hasMe) api.savePreferences({ [key]: value }).catch(() => {});
    },
    [hasMe],
  );

  const value: HalfnarpContextValue = {
    config,
    talks,
    talkByKey,
    tracks,
    trackByKey,
    me,
    updateMe,
    selection,
    toggle,
    replaceSelection,
    favourites,
    toggleFavourite,
    status,
    preferences,
    setPreference,
  };
  return <HalfnarpContext.Provider value={value}>{children}</HalfnarpContext.Provider>;
}
