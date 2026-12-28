import type {
  AdminMember,
  AdminOverview,
  AdminStats,
  AppConfig,
  AppSettings,
  HalfnarpTalk,
  Me,
  Preferences,
  SessionResponse,
  SharedSelection,
  TalkId,
  TeamPerson,
} from "@shared/types";

/** Talk list: same path and format as the original halfnarp. */
export const HALFNARP_API = "/-/talkpreferences";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, headers: { "content-type": "application/json", ...init?.headers } });
  if (res.status === 401 && !url.startsWith("/api/session") && !url.startsWith("/api/admin")) {
    // Blocked, new code issued, or session expired: fall back to the login screen.
    window.dispatchEvent(new Event("halfnarp:unauthorized"));
  }
  if (!res.ok) {
    let message = res.statusText;
    try {
      message = ((await res.json()) as { error?: string }).error ?? message;
    } catch {
      // keep status text
    }
    throw new ApiError(res.status, message);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

const send = (method: string, body?: unknown): RequestInit => ({
  method,
  body: body === undefined ? undefined : JSON.stringify(body),
});

export const api = {
  // Defaults for fields newer than a cached (max-age 300) config, so a deploy never crashes open tabs.
  config: () =>
    request<Partial<AppConfig> & Pick<AppConfig, "eventName">>("/api/config").then(
      (c): AppConfig => ({
        tracks: {},
        rooms: {},
        timezone: "Europe/Berlin",
        ...c,
      }),
    ),
  talks: () => request<HalfnarpTalk[]>(HALFNARP_API),

  session: () => request<SessionResponse>("/api/session"),
  login: (code: string) => request<{ ok: true; name: string }>("/api/session/login", send("POST", { code })),
  logout: () => request<void>("/api/session/logout", send("POST")),
  logoutAll: () => request<void>("/api/session/logout-all", send("POST")),
  adminLogin: (password: string) => request<{ ok: true }>("/api/session/admin", send("POST", { password })),
  adminLogout: () => request<void>("/api/session/admin/logout", send("POST")),

  // Settings defaults guard against an older Worker during a deploy.
  me: () =>
    request<Me>("/api/me").then((m) => ({
      ...m,
      share_with_team: m.share_with_team ?? true,
      preferences: m.preferences ?? {},
      favourite_ids: m.favourite_ids ?? [],
      paywall: m.paywall ?? false,
      settings: { teamVisibilityToggle: true, halfnarpLink: false, ...(m.settings as Partial<AppSettings> | undefined) },
    })),
  updateMe: (patch: { share_with_team: boolean }) => request<{ share_with_team: boolean }>("/api/me", send("PATCH", patch)),
  savePreferences: (patch: Preferences) => request<Preferences>("/api/me/preferences", send("PATCH", patch)),
  /** Returns the picks as stored: talks that no longer exist are dropped by the server. */
  savePicks: (talkIds: TalkId[], favouriteIds: TalkId[]) =>
    request<{ updated_at: string; talk_ids: TalkId[]; favourite_ids: TalkId[] }>(
      "/api/me",
      send("PUT", { talk_ids: talkIds, favourite_ids: favouriteIds }),
    ),
  team: () => request<TeamPerson[]>("/api/team"),

  /** Someone's picks behind /share/<hash>; works without logging in. */
  shared: (hash: string) => request<SharedSelection>(`/api/share/${encodeURIComponent(hash)}`),
  /** Create or refresh my link on the official halfnarp (sends my picks there). */
  createHalfnarpLink: () => request<{ halfnarp_hash: string }>("/api/me/halfnarp", send("POST")),
  /** Picks behind an official halfnarp share hash, for importing. */
  halfnarpPicks: (hash: string) => request<{ talk_ids: TalkId[] }>(`/api/halfnarp/${encodeURIComponent(hash)}`),
};

export const adminApi = {
  stats: () => request<AdminStats>("/api/admin/stats"),
  settings: () => request<AppSettings>("/api/admin/settings"),
  saveSettings: (patch: Partial<AppSettings>) => request<AppSettings>("/api/admin/settings", send("PATCH", patch)),
  overview: () => request<AdminOverview>("/api/admin/overview"),
  members: () => request<AdminMember[]>("/api/admin/members"),
  addMember: (name: string) =>
    request<{ id: string; name: string; login_code: string }>("/api/admin/members", send("POST", { name })),
  updateMember: (id: string, patch: { name?: string; revoked?: boolean; share_with_team?: boolean; paywall?: boolean }) =>
    request<void>(`/api/admin/members/${id}`, send("PATCH", patch)),
  newCode: (id: string) => request<{ login_code: string }>(`/api/admin/members/${id}/new-code`, send("POST")),
  deleteMember: (id: string) => request<void>(`/api/admin/members/${id}`, send("DELETE")),
};
