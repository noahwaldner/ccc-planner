import type { TeamPerson } from "@shared/types";
import type { Talk } from "./talks";

export type Match = "or" | "and";

export interface Row {
  talk: Talk;
  /** People (within the current people filter) who picked this talk. */
  who: TeamPerson[];
}

/**
 * Which talks to show:
 * - nobody selected: every talk at least one person picked
 * - OR: talks any selected person picked
 * - AND: talks every selected person picked (good for "what do Alex and Sam both go to?")
 */
export function filterTeamTalks(
  talks: Talk[],
  people: TeamPerson[],
  selectedIds: string[],
  match: Match,
  /** Also return talks that don't match (with an empty or partial `who`), after the matching ones. */
  includeUnmatched = false,
): Row[] {
  const pool = selectedIds.length ? people.filter((p) => selectedIds.includes(p.id)) : people;
  const picks = new Map(pool.map((p) => [p.id, new Set(p.talk_ids.map(String))]));
  const rows: Row[] = [];
  const rest: Row[] = [];
  for (const talk of talks) {
    const who = pool.filter((p) => picks.get(p.id)!.has(talk.key));
    const keep = selectedIds.length > 0 && match === "and" ? who.length === pool.length : who.length > 0;
    if (keep) rows.push({ talk, who });
    else if (includeUnmatched) rest.push({ talk, who });
  }
  return rows.concat(rest);
}

