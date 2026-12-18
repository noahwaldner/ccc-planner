# Running CCC Planner

Host your own copy for your group. Three ways:

- [Docker](#docker) (recommended): any server with Docker.
- [Cloudflare](#cloudflare): Workers + D1.
- [Development](#development): on your own computer.

## Docker

You need Docker with Compose, a domain pointing to the server, and ports 80 and 443 open.

1. Get the code and create your settings file:

   ```sh
   git clone https://github.com/noahwaldner/ccc-planner.git
   cd ccc-planner
   cp .env.example .env
   ```

2. Fill in `.env`:
   - `PUBLIC_URL`: the address people will open, e.g. `https://planner.example.org`
   - `SESSION_SECRET`: output of `openssl rand -base64 32`
   - `ADMIN_PASSWORD`: output of `openssl rand -base64 24`

3. Start it:

   ```sh
   docker compose up -d --build
   ```

4. Open `https://planner.example.org/admin`, log in with `ADMIN_PASSWORD` and add a member. Each member gets a
   login code and link to open the app. To pick talks yourself, add yourself too.

Caddy gets the HTTPS certificate by itself; the first start can take a minute.

### Try it on your own computer

Set `PUBLIC_URL=http://localhost:3000` in `.env`, then start only the app and open http://localhost:3000/admin:

```sh
docker compose up -d --build app
```

Use Chrome or Firefox: Safari doesn't accept the login cookies without HTTPS, not even on localhost.

### With your own reverse proxy

Start only the app, without Caddy:

```sh
docker compose up -d --build app
```

Forward your domain to `127.0.0.1:3000` (change the port with `APP_PORT`). The proxy must:

- serve HTTPS at exactly the address in `PUBLIC_URL`
- add the client's IP to `X-Forwarded-For`. Rate limits use the last entry. nginx:
  `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;`

### Update

```sh
git pull
docker compose up -d --build      # add "app" at the end if you use your own proxy
```

New database migrations are applied on start. Back up first.

### Back up

All data is one SQLite file in the `data` volume. This makes a consistent copy while the app is running:

```sh
docker compose exec app bun -e 'new (require("bun:sqlite").Database)("/data/ccc-planner.sqlite").run("VACUUM INTO \"/data/backup.sqlite\"")'
docker compose cp app:/data/backup.sqlite ./backup.sqlite
docker compose exec app rm /data/backup.sqlite
```

Keep `.env` with it: without the same `SESSION_SECRET`, the login codes and share links stop working. Treat the
backup like a password file, because it contains every member's login key.

### Restore

This replaces the current data:

```sh
docker compose stop app
docker compose run --rm --user root -v ./backup.sqlite:/restore.sqlite:ro app \
  sh -c 'rm -f /data/ccc-planner.sqlite* && cp /restore.sqlite /data/ccc-planner.sqlite && chown bun:bun /data/ccc-planner.sqlite'
docker compose up -d app
```

`docker compose down` keeps your data. `docker compose down -v` deletes it.

## Settings

Secrets and server settings are environment variables. Everything about the event is in JSON.

### Environment variables

| Variable | Required | What it does |
|---|---|---|
| `PUBLIC_URL` | yes (Docker) | Address people open, without a path. Must be `https://`, except for `localhost`. |
| `SESSION_SECRET` | yes | Signs login codes, sessions and share links. 32+ characters. Changing it invalidates all of them. |
| `ADMIN_PASSWORD` | yes | Password for `/admin`. 20+ characters. |
| `EVENT_FILE` | no | Compose only: your own event file, instead of `config/event.json`. |
| `APP_PORT` | no | Compose only: port on this machine for your own proxy. Default `3000`. |
| `TRUST_PROXY` | no | `true` = read the client's IP from `X-Forwarded-For`. Compose sets `true`; the bare image defaults to `false`. |
| `HALFNARP_UPSTREAM` | no | Replaces `halfnarpUpstream` from the event file, e.g. for test talks. |
| `HUB_API_TOKEN` | no | Hub API token, needed for assembly events and self-organized sessions. See [Hub API token](#hub-api-token). |
| `PORT`, `DATABASE_PATH`, `CONFIG_FILE` | no | Only when running the image or server without Compose. |

Only turn on `TRUST_PROXY` if the app can't be reached around the proxy. Otherwise anyone can fake their IP and
get around the rate limits.

### `config/event.json`

| Field | What it is |
|---|---|
| `eventId` | Separates the years. A new value starts with an empty member list; the old data stays in the database. |
| `eventName` | Shown in the app and calendar. |
| `timezone` | Conference time zone, e.g. `Europe/Berlin`. |
| `halfnarpUpstream` | Where the curated talk list comes from (halfnarp format). |
| `scheduleUpstream` | Optional. The hub's public `schedule.json`. Adds the events on assembly stages; needed for `hubApi`. |
| `hubApi` | Optional. Base URL of the hub API, e.g. `https://api.events.ccc.de/congress/2026/`. With `HUB_API_TOKEN`, adds all assembly events, self-organized sessions and lightning talks. |
| `forwardVotes` | `true` also sends every member's picks to the official halfnarp, so they count for the real Fahrplan. |
| `tracks` | halfnarp `track_id` → name and color. |
| `rooms` | halfnarp `room_id` → room name. |

To use your own, copy it so updates don't conflict:

```sh
cp config/event.json config/event.local.json    # ignored by Git
# edit it, and set EVENT_FILE=./config/event.local.json in .env
docker compose up -d --force-recreate app       # no rebuild needed
```

On Cloudflare the file is part of the deploy: edit `config/event.json` and deploy again.

## Cloudflare

1. Install the tools and create the database:

   ```sh
   bun install
   bunx wrangler d1 create ccc-planner
   ```

   Keep the name `ccc-planner`: wrangler finds the database by it, so `wrangler.jsonc` needs no changes. If
   wrangler offers to add the database to your config, say no.

2. Set the secrets and deploy:

   ```sh
   openssl rand -base64 32 | bunx wrangler secret put SESSION_SECRET
   bunx wrangler secret put ADMIN_PASSWORD      # 20+ characters, e.g. from: openssl rand -base64 24
   bunx wrangler secret put HUB_API_TOKEN       # optional, see "Hub API token" below
   bun run db:migrate:remote
   bun run deploy
   ```

3. The app is now on `*.workers.dev`. For your own domain, add it in the Cloudflare dashboard under Workers & Pages >
   `ccc-planner` > Settings > Domains & Routes (its zone must be in the same account).

### PR previews (optional)

Previews use their own database, never the live one.

1. Create the database and the preview secrets:

   ```sh
   bunx wrangler d1 create ccc-planner-preview   # don't add it to the config
   bun run db:migrate:preview
   openssl rand -base64 32 | bunx wrangler preview base-config secret put SESSION_SECRET
   bunx wrangler preview base-config secret put ADMIN_PASSWORD   # not the live one
   bunx wrangler preview base-config secret put HUB_API_TOKEN    # optional, can be the live one
   ```

2. In the dashboard, open Workers & Pages > `ccc-planner` > Settings > Bindings, select Previews Base, and add a D1
   binding named `DB` for `ccc-planner-preview`.
3. Under Settings > Build > Branch control, turn on preview builds.

All previews share this database. Run `bun run db:migrate:preview` when a PR adds a migration.

## Hub API token

halfnarp only has the curated talks. To also list assembly events, self-organized sessions and lightning talks
(members switch between *Curated* and *All events*), the app reads the hub API, which needs a token:

1. Log in to the hub, open your profile > API tokens.
2. Create a token with only the scope **View public items (`read_public`)**. Untick everything else.
3. Store it as `HUB_API_TOKEN`:
   - Cloudflare: `bunx wrangler secret put HUB_API_TOKEN` (or Workers & Pages > `ccc-planner` > Settings >
     Variables and Secrets, type *Secret*)
   - Docker: `HUB_API_TOKEN=…` in `.env`, then `docker compose up -d`
   - Development: `HUB_API_TOKEN=…` in `.dev.vars`

The token belongs to your hub account; it only reads public data and is never sent to the browser. Without it, the
app still works and adds only the events on assembly stages from `schedule.json`. `hubApi` and `scheduleUpstream`
in `config/event.json` must be set too (they are for 40C3).

## Development

```sh
bun install
cp .dev.vars.example .dev.vars   # local SESSION_SECRET + ADMIN_PASSWORD (dev-admin-password-local)
bun run db:migrate:local
bun run dev                      # http://localhost:5173, Worker + D1 run locally
bun test
```

To try the calendar views before the Fahrplan exists, point `HALFNARP_UPSTREAM` in `.dev.vars` at any halfnarp
JSON that has `start_time`s.

The app is the same on both platforms: `worker/` holds the API, `worker/index.ts` starts it on Cloudflare and
`server/` runs it on Bun with SQLite.

## Problems

| What you see | Fix |
|---|---|
| The app container keeps restarting | `docker compose logs app` names the setting to fix. |
| "Cross-site request blocked." | `PUBLIC_URL` isn't exactly the address in the browser (`https`, `www`, port). |
| Logging in works, but you're logged out right away | The page isn't on HTTPS. |
| "Too many requests" for everyone at once | Your proxy doesn't send `X-Forwarded-For`, or `TRUST_PROXY` is off. |
| No HTTPS certificate | The domain must point to this server, with ports 80 and 443 open. See `docker compose logs caddy`. |
| "The talk list is unavailable right now." | The server can't reach `halfnarpUpstream`. |
