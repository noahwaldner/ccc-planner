import path from "node:path";

/**
 * The client's address: the socket, or behind a trusted proxy the last X-Forwarded-For entry (the one
 * that proxy added; everything before it can be made up by the client).
 */
export function clientAddress(socketIp: string | undefined, forwardedFor: string | null, trustProxy: boolean): string {
  const forwarded = trustProxy ? forwardedFor?.split(",").at(-1)?.trim() : undefined;
  return (forwarded || socketIp || "local").replace(/^::ffff:(?=\d+\.)/i, "");
}

/**
 * The request as the app should see it: on the public address (a proxy forwards plain http, which would
 * fail the same-origin check) and with the client's IP in the header the app reads.
 */
export function publicRequest(req: Request, publicOrigin: string, ip: string): Request {
  const { pathname, search } = new URL(req.url);
  const headers = new Headers(req.headers);
  headers.set("cf-connecting-ip", ip);
  // Concatenated, not resolved: a path like "//evil.example" must not change the host.
  return new Request(`${publicOrigin}${pathname}${search}`, { method: req.method, headers, body: req.body });
}

/** Headers of the `/*` block in public/_headers (Cloudflare's format), so both platforms share one list. */
export function parseHeadersFile(text: string): [string, string][] {
  const out: [string, string][] = [];
  let inAll = false;
  for (const line of text.split("\n")) {
    if (!line.trim() || line.startsWith("#")) continue;
    if (!/^\s/.test(line)) inAll = line.trim() === "/*";
    else if (inAll) {
      const colon = line.indexOf(":");
      const name = line.slice(0, colon).trim();
      let value = line.slice(colon + 1).trim();
      // Someone else's other subdomains may not have https; only speak for this host.
      if (name.toLowerCase() === "strict-transport-security") value = value.replace(/;\s*includeSubDomains/i, "");
      out.push([name, value]);
    }
  }
  return out;
}

/** Serves the built web app; unknown paths get index.html (the app does its own routing). */
export function staticFiles(root: string, headers: [string, string][]) {
  const base = path.resolve(root);
  return async (req: Request): Promise<Response> => {
    if (req.method !== "GET" && req.method !== "HEAD") return new Response("Method not allowed", { status: 405 });
    let pathname = "/";
    try {
      pathname = decodeURIComponent(new URL(req.url).pathname);
    } catch {
      // malformed escape: serve the app
    }
    const wanted = path.resolve(base, `.${pathname}`);
    const allowed = wanted.startsWith(base + path.sep) && !path.basename(wanted).startsWith("_") && !pathname.includes("\0");
    let file = allowed ? Bun.file(wanted) : null;
    const found = file !== null && (await file.exists());
    if (!file || !found) file = Bun.file(path.join(base, "index.html"));
    const hashed = found && pathname.startsWith("/assets/");
    return new Response(file, {
      headers: [
        ...headers,
        ["content-type", file.type],
        ["cache-control", hashed ? "public, max-age=31536000, immutable" : "no-cache"],
      ],
    });
  };
}

const COMPRESSIBLE = /^(text\/|application\/(json|javascript)|image\/svg)/;

export async function gzip(req: Request, res: Response): Promise<Response> {
  if (
    req.method === "HEAD" ||
    !res.body ||
    res.headers.has("content-encoding") ||
    !/\bgzip\b/.test(req.headers.get("accept-encoding") ?? "") ||
    !COMPRESSIBLE.test(res.headers.get("content-type") ?? "")
  ) {
    return res;
  }
  const headers = new Headers(res.headers);
  headers.set("content-encoding", "gzip");
  headers.append("vary", "accept-encoding");
  headers.delete("content-length");
  return new Response(Bun.gzipSync(await res.arrayBuffer()), { status: res.status, headers });
}
