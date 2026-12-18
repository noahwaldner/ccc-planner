/** OpenAPI 3.1 description of /api/v1, served at /api/v1/openapi.json. Keep in sync with worker/v1.ts. */
export function openApiSpec(origin: string, eventName: string) {
  const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
  const json = (schema: object, description = "OK") => ({ description, content: { "application/json": { schema } } });
  const query = (name: string, description: string, schema: object = { type: "string" }) => ({
    name,
    in: "query",
    required: false,
    description,
    schema,
  });
  const briefParam = query("brief", "1 = leave out abstracts (much smaller response).", { type: "string", enum: ["1", "0"] });
  const errors = {
    "401": json(ref("Error"), "Missing or invalid login code"),
    "429": json(ref("Error"), "Rate limited (120 requests/min per IP and per member, 30 writes/min per member)"),
  };
  const secured = [{ bearer: [] }];

  return {
    openapi: "3.1.0",
    info: {
      title: `CCC Planner API (${eventName})`,
      version: "1",
      description:
        "Plan which Chaos Communication Congress talks to see. Talks are public. Everything about you and your team " +
        "needs your login code (XXXX-XXXX-XXXX-XXXX, shown under your name in the app) as a Bearer token. It gives " +
        "full access to your picks, so only give it to tools you trust. Times are null until the Fahrplan is published. Times are given in UTC (`start`) and in the " +
        "conference timezone (`start_local`); `day` is the conference day, where talks after midnight count to the day before.",
    },
    servers: [{ url: `${origin}/api/v1` }],
    components: {
      securitySchemes: { bearer: { type: "http", scheme: "bearer", description: "Your login code, XXXX-XXXX-XXXX-XXXX (dashes optional)" } },
      schemas: {
        Error: { type: "object", properties: { error: { type: "string" } }, required: ["error"] },
        TalkId: { oneOf: [{ type: "integer" }, { type: "string" }] },
        Talk: {
          type: "object",
          properties: {
            id: ref("TalkId"),
            title: { type: "string" },
            speakers: { type: "string" },
            abstract: { type: "string", description: "Plain text; omitted with ?brief=1" },
            language: { type: "string", examples: ["en", "de"] },
            track: { type: ["string", "null"] },
            room: { type: ["string", "null"] },
            day: { type: ["string", "null"], format: "date" },
            start: { type: ["string", "null"], format: "date-time" },
            end: { type: ["string", "null"], format: "date-time" },
            start_local: { type: ["string", "null"], examples: ["14:30"] },
            end_local: { type: ["string", "null"] },
            duration_min: { type: "integer" },
            kind: {
              type: "string",
              enum: ["curated", "assembly", "sos"],
              description: "curated = Fahrplan talk, assembly = an assembly's own event (track = assembly name), sos = self-organized session",
            },
            picked: { type: "boolean", description: "Only when called with a login code" },
          },
          required: ["id", "title", "speakers", "language", "duration_min", "kind"],
        },
        TalkList: {
          type: "object",
          properties: { count: { type: "integer" }, talks: { type: "array", items: ref("Talk") } },
        },
        Conflict: {
          type: "object",
          properties: {
            day: { type: "string", format: "date" },
            start: { type: "string", format: "date-time" },
            end: { type: "string", format: "date-time" },
            start_local: { type: "string" },
            end_local: { type: "string" },
            overlap_min: { type: "integer" },
            talks: {
              type: "array",
              items: {
                allOf: [
                  ref("Talk"),
                  {
                    type: "object",
                    properties: { team: { type: "array", items: { type: "string" }, description: "Teammates who also picked it" } },
                  },
                ],
              },
            },
          },
        },
        FreeSlot: {
          type: "object",
          properties: {
            day: { type: "string", format: "date" },
            start: { type: "string", format: "date-time" },
            end: { type: "string", format: "date-time" },
            start_local: { type: "string" },
            end_local: { type: "string" },
            free_min: { type: "integer" },
            fits: { type: "array", items: ref("Talk"), description: "Unpicked talks that fit completely" },
          },
        },
        SavedPicks: {
          type: "object",
          properties: {
            updated_at: { type: "string", format: "date-time" },
            talk_ids: { type: "array", items: ref("TalkId") },
            favourite_ids: {
              type: "array",
              items: ref("TalkId"),
              description: "The starred subset of talk_ids: the must-see picks, to keep when picks overlap",
            },
          },
        },
        PicksList: {
          allOf: [
            ref("TalkList"),
            {
              type: "object",
              properties: {
                updated_at: { type: "string", format: "date-time" },
                favourite_ids: { type: "array", items: ref("TalkId"), description: "Which of these picks are starred" },
              },
            },
          ],
        },
      },
    },
    paths: {
      "/talks": {
        get: {
          operationId: "listTalks",
          summary: "Search the talk list",
          description: "Public. With a login code, each talk has `picked`. Sorted by start time; unscheduled talks last.",
          parameters: [
            query("q", "Text in title, speakers, abstract or track (case-insensitive)"),
            query("track", "Track name, partial match (e.g. 'security'). Assembly events have their assembly as track, self-organized sessions 'Self-organized sessions'"),
            query("kind", "Comma-separated: curated, assembly, sos. Default: all"),
            query("day", "Conference day YYYY-MM-DD"),
            query("language", "e.g. en, de"),
            query("picked", "true/false: only my picks or only the others (needs a login code)"),
            query("scheduled", "true/false: only talks with / without a time slot"),
            briefParam,
          ],
          responses: { "200": json(ref("TalkList")), ...errors },
        },
      },
      "/talks/{id}": {
        get: {
          operationId: "getTalk",
          summary: "One talk",
          parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
          responses: { "200": json(ref("Talk")), "404": json(ref("Error"), "No such talk"), ...errors },
        },
      },
      "/me": {
        get: {
          operationId: "getMe",
          summary: "Who the login code belongs to",
          security: secured,
          responses: {
            "200": json({
              type: "object",
              properties: {
                id: { type: "string" },
                name: { type: "string" },
                picks: { type: "integer" },
                favourites: { type: "integer", description: "How many of the picks are starred" },
                updated_at: { type: "string" },
              },
            }),
            ...errors,
          },
        },
      },
      "/me/picks": {
        get: {
          operationId: "getMyPicks",
          summary: "My picks, sorted by start time",
          security: secured,
          parameters: [briefParam],
          responses: { "200": json(ref("PicksList")), ...errors },
        },
        put: {
          operationId: "replaceMyPicks",
          summary: "Replace all my picks",
          security: secured,
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    talk_ids: { type: "array", items: ref("TalkId"), maxItems: 1000 },
                    favourite_ids: {
                      type: "array",
                      items: ref("TalkId"),
                      maxItems: 1000,
                      description: "Star these picks as must-see. Omit to keep the current stars. Always filtered to talk_ids.",
                    },
                  },
                  required: ["talk_ids"],
                },
              },
            },
          },
          responses: { "200": json(ref("SavedPicks")), ...errors },
        },
        post: {
          operationId: "changeMyPicks",
          summary: "Add and/or remove picks",
          description: "Unknown talk ids are not stored; they come back in `unknown`.",
          security: secured,
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: { add: { type: "array", items: ref("TalkId") }, remove: { type: "array", items: ref("TalkId") } },
                },
              },
            },
          },
          responses: {
            "200": json({
              allOf: [
                ref("SavedPicks"),
                {
                  type: "object",
                  properties: {
                    added: { type: "array", items: ref("TalkId") },
                    removed: { type: "array", items: ref("TalkId") },
                    unknown: { type: "array", items: ref("TalkId") },
                  },
                },
              ],
            }),
            ...errors,
          },
        },
      },
      "/me/conflicts": {
        get: {
          operationId: "getMyConflicts",
          summary: "Where my picks overlap",
          description:
            "Each conflict is a span where two or more of my picks run at once, with the talks involved and which " +
            "teammates picked each. Use it to decide what to drop. Empty (with a note) before the Fahrplan is out.",
          security: secured,
          responses: {
            "200": json({
              type: "object",
              properties: {
                scheduled: { type: "boolean" },
                note: { type: "string" },
                conflicts: { type: "array", items: ref("Conflict") },
                unscheduled_picks: { type: "array", items: ref("TalkId") },
              },
            }),
            ...errors,
          },
        },
      },
      "/me/free": {
        get: {
          operationId: "getMyFreeSlots",
          summary: "Gaps in my schedule and talks that fit",
          description: "From each day's first to last talk. A day without picks is one big slot.",
          security: secured,
          parameters: [query("day", "Only this conference day (YYYY-MM-DD)"), query("min", "Shortest gap in minutes (default 20)", { type: "integer" })],
          responses: {
            "200": json({
              type: "object",
              properties: { scheduled: { type: "boolean" }, note: { type: "string" }, slots: { type: "array", items: ref("FreeSlot") } },
            }),
            ...errors,
          },
        },
      },
      "/team": {
        get: {
          operationId: "getTeam",
          summary: "Everyone's picks (members who share them with the team)",
          security: secured,
          responses: {
            "200": json({
              type: "object",
              properties: {
                people: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: { name: { type: "string" }, is_me: { type: "boolean" }, talk_ids: { type: "array", items: ref("TalkId") } },
                  },
                },
              },
            }),
            ...errors,
          },
        },
      },
    },
  };
}
