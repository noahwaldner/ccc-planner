import type { PreferenceKey } from "@shared/types";
import { useCallback } from "react";
import { useHalfnarp } from "@/hooks/use-halfnarp";
import { useUrlState } from "@/lib/url-state";

/**
 * An on/off view setting that is remembered per member and mirrored in the URL.
 * On load an explicit URL value (`?param=1` / `0`, e.g. from a shared link) wins, then the member's
 * saved choice, then `fallback`. Changing it updates both. Without `key` it only lives in the URL.
 */
export function usePreferenceFlag(param: string, key: PreferenceKey | undefined, fallback: boolean) {
  const { preferences, setPreference } = useHalfnarp();
  const initial = (key && preferences[key]) ?? fallback;
  const parse = (raw: string | null) => (raw === "1" ? true : raw === "0" ? false : initial);
  // Only put the flag in the URL when it differs from what this member would get anyway (saved choice, else fallback).
  const serialize = useCallback((v: boolean) => (v === initial ? null : v ? "1" : "0"), [initial]);
  const [value, setValue] = useUrlState(param, parse, serialize);
  const set = useCallback(
    (v: boolean) => {
      setValue(v);
      if (key) setPreference(key, v);
    },
    [setValue, setPreference, key],
  );
  return [value, set] as const;
}
