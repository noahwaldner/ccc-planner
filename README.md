<h1 align="center">
  <img src="assets/readme/logo.svg" alt="" width="48" valign="middle" /> CCC Planner
</h1>

<p align="center">
  <img src="https://img.shields.io/badge/event-40C3-c2410c?style=flat-square" alt="Event: 40C3" />
  <a href="docs/running.md#docker"><img src="https://img.shields.io/badge/runs%20on-Docker%20%7C%20Cloudflare-1f1f1f?style=flat-square" alt="Runs on Docker or Cloudflare" /></a>
  <a href="docs/api.md"><img src="https://img.shields.io/badge/API-OpenAPI%203.1-c2410c?style=flat-square" alt="API: OpenAPI 3.1" /></a>
  <a href="LICENSE.md"><img src="https://img.shields.io/badge/license-PolyForm%20Noncommercial-1f1f1f?style=flat-square" alt="License: PolyForm Noncommercial" /></a>
</p>

<p align="center">
  <strong>Too many talks. One plan.</strong><br/>
  Plan your Chaos Communication Congress together with your friends, hackspace or team.
</p>

<h3 align="center"><a href="docs/running.md"><ins>Set up your own</ins></a> · <a href="docs/how-it-works.md"><ins>How it works</ins></a></h3>

<p align="center">
  <picture><source media="(prefers-reduced-motion: reduce)" srcset="assets/readme/hero-still.webp"><img src="assets/readme/hero.webp" alt="Picking a talk, starring it, resolving the conflict it causes, then finding the talks two people have in common in the team view." width="960" /></picture>
</p>

Pick the talks you want to see, sort out the ones that overlap, and find out where everyone
else is going. The talks come straight from the official
[halfnarp](https://halfnarp.events.ccc.de), so changes to the programme show
up by themselves.

CCC Planner is invite-only and made for small groups. You host it yourself, and picks
only leave your copy if you choose to send them to halfnarp.

## Features

<table>
<tr>
<td width="50%" valign="middle">

### Find your talks

Search the whole programme, or filter it by track and language. One click picks a talk,
and every change saves by itself.

[How picking works →](docs/how-it-works.md)

</td>
<td width="50%">
  <picture><source media="(prefers-reduced-motion: reduce)" srcset="assets/readme/pick-still.webp"><img src="assets/readme/pick.webp" alt="Searching the talk list for wifi, selecting a talk, then filtering the list by the Science track." width="100%" /></picture>
</td>
</tr>
<tr>
<td width="50%" valign="middle">

### Solve conflicts

See at a glance which picks overlap. Star the talks you can't miss and drop the rest,
one conflict at a time or all at once.

[How conflicts work →](docs/how-it-works.md)

</td>
<td width="50%">
  <picture><source media="(prefers-reduced-motion: reduce)" srcset="assets/readme/conflicts-still.webp"><img src="assets/readme/conflicts.webp" alt="Three overlapping picks, each with a starred favourite, resolved one by one and then all at once." width="100%" /></picture>
</td>
</tr>
<tr>
<td width="50%" valign="middle">

### See who goes where

Everyone's picks in one place. Choose a few people and find the talks any of them, or all
of them, want to see.

[How the team view works →](docs/how-it-works.md)

</td>
<td width="50%">
  <picture><source media="(prefers-reduced-motion: reduce)" srcset="assets/readme/team-still.webp"><img src="assets/readme/team.webp" alt="The team view filtered to two people, switched to show only the talks both of them picked." width="100%" /></picture>
</td>
</tr>
<tr>
<td width="50%" valign="middle">

### Find time together

Choose the people you want to meet. The green blocks in the schedule show when none of
them has a talk.

[How the team view works →](docs/how-it-works.md)

</td>
<td width="50%">
  <picture><source media="(prefers-reduced-motion: reduce)" srcset="assets/readme/free-time-still.webp"><img src="assets/readme/free-time.webp" alt="The team schedule with two people selected, and green blocks marking the time both are free." width="100%" /></picture>
</td>
</tr>
<tr>
<td width="50%" valign="middle">

### Keep it in your calendar

Subscribe once from your calendar app. The feed follows your picks and changes to the
Fahrplan.

[How it stays up to date →](docs/how-it-works.md)

</td>
<td width="50%">
  <picture><source media="(prefers-reduced-motion: reduce)" srcset="assets/readme/calendar-still.webp"><img src="assets/readme/calendar.webp" alt="Opening the calendar menu and copying the personal calendar URL." width="100%" /></picture>
</td>
</tr>
<tr>
<td width="50%" valign="middle">

### Share your picks

Send a read-only link that works without a login, or bring in a selection you already made
on [halfnarp](https://halfnarp.events.ccc.de). You decide whether your team sees your picks.

[How sharing works →](docs/how-it-works.md)

</td>
<td width="50%">
  <picture><source media="(prefers-reduced-motion: reduce)" srcset="assets/readme/sharing-still.webp"><img src="assets/readme/sharing.webp" alt="The sharing dialog with a personal link, then the read-only page that link opens." width="100%" /></picture>
</td>
</tr>
<tr>
<td width="50%" valign="middle">

### No accounts, no passwords

Everyone gets one personal code. Scan the QR code to continue on another device, or log
out everywhere if you lose one.

[How logins are protected →](docs/security.md)

</td>
<td width="50%">
  <picture><source media="(prefers-reduced-motion: reduce)" srcset="assets/readme/devices-still.webp"><img src="assets/readme/devices.webp" alt="A member's login code with its QR code, and buttons to copy it or log out everywhere." width="100%" /></picture>
</td>
</tr>
<tr>
<td width="50%" valign="middle">

### Works on your phone

The same schedule, filters and team view, made to fit the screen you have with you between
two talks.

[How it works →](docs/how-it-works.md)

</td>
<td width="50%">
  <img src="assets/readme/phone.webp" alt="The personal schedule and the team list on a phone." width="100%" />
</td>
</tr>
<tr>
<td width="50%" valign="middle">

### Run it for your group

Add members, hand out codes, and see the most wanted talks and how picks grow over time.
Export the votes as CSV.

[What the admin can do →](docs/how-it-works.md)

</td>
<td width="50%">
  <picture><source media="(prefers-reduced-motion: reduce)" srcset="assets/readme/admin-still.webp"><img src="assets/readme/admin.webp" alt="The admin area: members, pick statistics over time, the most wanted talks and the settings." width="100%" /></picture>
</td>
</tr>
</table>

## Made for scripts and AI agents, too

Everything you can do with your picks also works through a REST API. Ask when you have at
least 45 minutes free, and what fits into the gap:

```sh
curl -H "Authorization: Bearer $CODE" \
  "https://planner.example.org/api/v1/me/free?min=45"
```

Your server describes the API at `/api/v1/openapi.json`, and for AI agents at `/llms.txt`.

[Use the API →](docs/api.md)

## Set up your own

You need a server with Docker, or a Cloudflare account. The guide covers both, plus
settings, updates and backups.

[Read the setup guide →](docs/running.md)

## Docs

| Guide | What's inside |
| --- | --- |
| [Running it](docs/running.md) | Docker, Cloudflare, settings, updates, backups and development |
| [How it works](docs/how-it-works.md) | Members, team view, sharing, admin and where the talks come from |
| [API](docs/api.md) | Login, endpoints and examples |
| [Security](docs/security.md) | Login codes, rate limits, sessions and hardening |

Built with [Bun](https://bun.sh), [React](https://react.dev), [Vite](https://vite.dev),
[Tailwind CSS](https://tailwindcss.com), [shadcn/ui](https://ui.shadcn.com),
[Hono](https://hono.dev) and SQLite.

## License

[PolyForm Noncommercial 1.0.0](LICENSE.md). Use, change and share it for noncommercial
purposes, and keep the license and copyright notice. That makes it source-available, not
open source.

Inspired by the original [halfnarp](https://github.com/tomster/halfnarp) © Tom Lazar & Dirk
Engling, Beerware license. This is a community project, not an official CCC service.
