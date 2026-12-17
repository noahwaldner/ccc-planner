import { useEffect, useState } from "react";

/**
 * The current time, shiftable for testing: open the app with `?now=2026-12-27T14:20` (any string
 * `new Date()` parses; without an offset it is read in the browser's local time) and the clock starts
 * there and keeps ticking. The offset is read once at load, so it survives other query param changes.
 */
const offsetMs = (() => {
  const raw = new URLSearchParams(window.location.search).get("now");
  if (!raw) return 0;
  // A "+" in a query string arrives as a space ("…T14:20 01:00"), so put it back.
  const t = new Date(raw.trim().replace(" ", "+")).getTime();
  return Number.isNaN(t) ? 0 : t - Date.now();
})();

export function now(): Date {
  return new Date(Date.now() + offsetMs);
}

/** `now()`, re-rendered every `everyMs`. */
export function useNow(everyMs = 30_000): Date {
  const [date, setDate] = useState(now);
  useEffect(() => {
    const id = window.setInterval(() => setDate(now()), everyMs);
    return () => window.clearInterval(id);
  }, [everyMs]);
  return date;
}
