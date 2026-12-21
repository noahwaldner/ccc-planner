# How it works

- **Members and login codes.** The admin adds a member by name. Each member gets one login code
  (`XXXX-XXXX-XXXX-XXXX`) and link (`/invite/CODE`) that works on all their devices, permanently.
  Members see their own code + QR via the button with their name in the top bar.
- **Personal** is your own picks (saved automatically). "Show unselected" is on by default.
- **Team** is everyone's picks: filter by people, combine with **Any (OR)** / **All (AND)**, switch between cards,
  a talk × person table ("who goes where") and a per-day schedule once the Fahrplan has times.
  "Show unselected" is off by default.
- **Sharing** (button in the top bar):
  - *Share my picks with the team* (on by default; the admin can hide this option in Settings): when off, you're left out of Team entirely (picks, avatars, people
    filter), enforced by the server. Admin still sees you, marked "Hidden", and can switch it for any member too.
  - *Share link* `/share/<hash>`: read-only view of your picks, no login needed. Like halfnarp's `hashed_uid`
    it's 64 hex chars derived from your secret login key, but keyed with the server secret (HMAC) so it can't be
    reversed offline. A new login code = a new link.
  - *Open in official halfnarp* (off by default; the admin turns it on in Admin → Settings): on request, sends your picks to halfnarp.events.ccc.de (POST, then PUT like its own
    frontend) and gives you `https://halfnarp.events.ccc.de/#<hashed_uid>`. After that every change is synced there.
  - *Import from halfnarp*: paste a halfnarp link (or hash); after a "N selected talks will be lost" warning it
    replaces your picks.
- **Conflicts** list the picks that overlap. Star a pick to mark it as a favourite: "Keep favourite" drops the picks it
  clashes with, "Resolve all" does that for every conflict with a favourite.
- **Free time** in the Team schedule marks the gaps in which none of the selected people has a talk.
- **Calendar** ("Add to calendar"): a personal feed for calendar apps. It follows new picks and Fahrplan changes; how
  quickly depends on how often the app refreshes it. A new login code gives a new URL.
- **Admin** (`/admin`, password) → Members: add, rename (names are unique), show/copy code, issue a new code
  (logs out all their devices), block/unblock, hide from team, delete. Most wanted: top talks and a CSV export.
  Stats: totals, picks and members-with-picks over time, and picks per member (history: one row per member
  per day, updated when they save).
  Settings: whether members may hide themselves from the team, and whether "Open in official halfnarp" is shown.
  To pick talks yourself, add yourself as a member.

## Talks come from the original halfnarp API

`GET /-/talkpreferences` returns the talk list in the original halfnarp format, proxied from
`https://halfnarp.events.ccc.de/-/talkpreferences` and cached for 5 minutes. Nothing is bundled.
That JSON only has `track_id`, so track and room names live in `config/event.json`.

### Assembly events and self-organized sessions

halfnarp only has the curated talks. The same list also gets the hub's other events, each with a `kind`:

- From the public `schedule.json` (`scheduleUpstream`): events on assembly stages. It also links hub events to
  halfnarp's ids, so curated talks aren't listed twice.
- From the hub API (`hubApi`, needs the `HUB_API_TOKEN` secret, see [running.md](running.md#hub-api-token)):
  everything else. `GET /events/` (all pages), plus `/assemblies/`, `/rooms/` and `/conference/tracks/` for the
  names the events refer to. Internal events and blockers are left out.

| Hub kind | Here | Track |
|---|---|---|
| `official` (not in halfnarp), `lightning` | `curated` | the hub track; "Lightning talks" |
| `assembly` | `assembly` | the assembly: every assembly is its own track |
| `sos` | `sos` | "Self-organized sessions", one track for all |

Events without a stage share one schedule column per kind; overlapping events sit side by side. Events longer than
12 hours (multi-day CTFs) only show in the list. Members switch between *All events* (the default) and *Curated* on
Personal and Team (remembered per member, `?all=0` in the URL for Curated). Only halfnarp's own talks are sent to halfnarp. If the hub is
down, the curated talks still load and the rest is retried after a minute. If a picked talk is missing because of that,
the calendar feed returns an error, so that calendar apps keep the copy they have.

Set `forwardVotes` to `true` there to also send every member's picks to the upstream halfnarp (POST, then PUT), so they
still count for the official Fahrplan. It's off by default so testing doesn't pollute their data.

## Each year

Update `config/event.json`: `eventId`, `eventName`, `tracks` and `rooms`. Data is separated by `eventId`.
