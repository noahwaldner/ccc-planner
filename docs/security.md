# Security

Audited Nov 2026; every finding below is fixed and was re-tested against the attacks that found it.

- **Nothing private without logging in.** Public: the page itself (static), the talk list
  (public CCC data, cached) and share links (`/api/share/<hash>`: one name and its picks, read-only).
- **Login codes** are 80 bits (10-char key + 6-char HMAC checksum); typos and guesses are rejected without a
  database read.
  The public API (`/api/v1`) takes the same code as a Bearer token: same checksum check, failed attempts count
  against the login limit, and an extra 120 req/min per member.
- **Rate limits** run before anything touches the database: 120 req/min per IP and 8/min for login attempts (IPv6 grouped
  per /64, so rotating addresses doesn't help), 30 writes/min per member, and 10 admin password attempts/min in
  total from all IPs.
- **Writes are bounded:** picks must be real talks (max 500), and history is one row per member per day, so a
  member can't fill up the database or burn the D1 write quota.
- **Sessions:** `__Host-` cookies (HttpOnly, Secure, SameSite), pinned to this host. "Log out everywhere" and a new
  login code end a member's sessions on all devices; "Sign out of admin" ends all admin sessions. Opening someone
  else's login link asks before switching accounts.
- **Cross-site requests:** every change must come from this origin (`Origin`/`Sec-Fetch-Site` checked), which also
  covers other subdomains of the same domain. Bodies over 64 kB are refused.
- **Browser headers** (`public/_headers`): strict CSP (no inline or third-party scripts), no framing
  (clickjacking), HSTS, no referrer leaks.
- **Admin password:** min. 20 characters, compared without leaking its length.

Recommended on top, on Cloudflare (dashboard, free):
1. **Cloudflare Access** in front of `/admin*` and `/api/admin/*` (email one-time code): admin can then only be
   reached by you, password or not.
2. **WAF rate-limiting rule** on `/api/*` and `/-/*` (e.g. 30 requests / 10 s per IP): stops floods before the
   Worker runs, so they don't count against the 100k requests/day.

On the free plan Cloudflare doesn't bill overages: if a limit is hit, requests fail until the daily reset (00:00 UTC).
