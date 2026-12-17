import { useEffect, useState } from "react";

/**
 * Page state mirrored in the query string, so filtered views can be shared, reloaded and bookmarked.
 * Uses replaceState: typing in the search box doesn't flood the back button.
 */

export function readParam(name: string): string | null {
  return new URLSearchParams(window.location.search).get(name);
}

export function readList(name: string): string[] {
  const raw = readParam(name);
  return raw ? raw.split(",").filter(Boolean) : [];
}

/** Set (or remove, with null/""/[]) query params, keeping all others. */
export function writeParams(update: Record<string, string | string[] | null>) {
  const params = new URLSearchParams(window.location.search);
  for (const [key, value] of Object.entries(update)) {
    const str = Array.isArray(value) ? value.join(",") : value;
    if (str === null || str === "") params.delete(key);
    else params.set(key, str);
  }
  const qs = params.toString().replace(/%2C/g, ",");
  const next = `${window.location.pathname}${qs ? `?${qs}` : ""}${window.location.hash}`;
  if (next !== `${window.location.pathname}${window.location.search}${window.location.hash}`) {
    window.history.replaceState(window.history.state, "", next);
  }
}

/** useState that starts from a query param and writes changes back (null = remove from URL). */
export function useUrlState<T>(name: string, parse: (raw: string | null) => T, serialize: (value: T) => string | null) {
  const [value, setValue] = useState<T>(() => parse(readParam(name)));
  useEffect(() => writeParams({ [name]: serialize(value) }), [name, value, serialize]);
  return [value, setValue] as const;
}

/** The talk whose details dialog is open (?talk=ID). */
const asNullable = (v: string | null) => v;
export function useOpenTalk() {
  return useUrlState<string | null>("talk", (raw) => raw, asNullable);
}
