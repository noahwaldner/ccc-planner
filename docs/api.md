# Public API (for scripts and AI agents)

REST API at `/api/v1`, described in `/api/v1/openapi.json` (OpenAPI 3.1) and `/llms.txt` (for agents).
Talks are public; everything else takes the member's login code as `Authorization: Bearer XXXX-XXXX-XXXX-XXXX`
(same code as in the app, so a new code from the admin also cuts off scripts).

```sh
curl -H "Authorization: Bearer $CODE" https://planner.example.org/api/v1/me/conflicts
curl -H "Authorization: Bearer $CODE" -X POST -d '{"remove":[123]}' https://planner.example.org/api/v1/me/picks
```

Main endpoints: `/talks` (search), `/me/picks` (read, replace, add/remove), `/me/conflicts` (overlapping picks
plus which teammates picked each), `/me/free` (gaps and talks that fit), `/team`. Conflict and free-time logic lives
in `shared/` and is the same code the web app uses.
