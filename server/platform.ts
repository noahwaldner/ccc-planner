import { timingSafeEqual } from "node:crypto";

/** Stand-ins for what the Cloudflare runtime provides and Bun doesn't. */

/** Same shape as a Workers rate limit binding: `limit` requests per `period` seconds and key, in memory. */
export function rateLimiter(limit: number, period: number, now: () => number = Date.now): RateLimit {
  const windows = new Map<string, { count: number; until: number }>();
  let nextSweep = 0;
  return {
    async limit({ key }) {
      const t = now();
      if (t >= nextSweep) {
        for (const [k, w] of windows) if (w.until <= t) windows.delete(k);
        nextSweep = t + period * 1000;
      }
      let w = windows.get(key);
      if (!w || w.until <= t) windows.set(key, (w = { count: 0, until: t + period * 1000 }));
      w.count++;
      return { success: w.count <= limit };
    },
  };
}

/** In-memory `caches.default`; entries live as long as their `max-age`. */
function memoryCache() {
  const entries = new Map<string, { res: Response; until: number }>();
  return {
    async match(req: Request) {
      const hit = entries.get(req.url);
      return hit && hit.until > Date.now() ? hit.res.clone() : undefined;
    },
    async put(req: Request, res: Response) {
      const maxAge = Number(res.headers.get("cache-control")?.match(/max-age=(\d+)/)?.[1] ?? 0);
      entries.set(req.url, { res, until: Date.now() + maxAge * 1000 });
    },
  };
}

export function installGlobals() {
  Object.assign(globalThis, { caches: { default: memoryCache() } });
  const bytes = (v: ArrayBuffer | ArrayBufferView) =>
    v instanceof ArrayBuffer ? new Uint8Array(v) : new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
  Object.assign(crypto.subtle, {
    timingSafeEqual: (a: ArrayBuffer | ArrayBufferView, b: ArrayBuffer | ArrayBufferView) => timingSafeEqual(bytes(a), bytes(b)),
  });
}
