import { expect, test } from "bun:test";
import type { TeamPerson } from "../shared/types";
import { filterTeamTalks } from "../src/lib/team";
import type { Talk } from "../src/lib/talks";

const talk = (key: string) => ({ key, title: key }) as Talk;
const talks = ["a", "b", "c", "d"].map(talk);
const people: TeamPerson[] = [
  { id: "alex", name: "Alex", talk_ids: ["a", "b"], is_me: false },
  { id: "sam", name: "Sam", talk_ids: ["b", "c"], is_me: false },
  { id: "kim", name: "Kim", talk_ids: ["b"], is_me: true },
];
const keys = (rows: ReturnType<typeof filterTeamTalks>) => rows.map((r) => r.talk.key);

test("nobody selected: every talk someone picked", () => {
  expect(keys(filterTeamTalks(talks, people, [], "or"))).toEqual(["a", "b", "c"]);
});

test("OR: talks any selected person picked", () => {
  expect(keys(filterTeamTalks(talks, people, ["alex", "sam"], "or"))).toEqual(["a", "b", "c"]);
});

test("AND: only talks every selected person picked", () => {
  expect(keys(filterTeamTalks(talks, people, ["alex", "sam"], "and"))).toEqual(["b"]);
  expect(keys(filterTeamTalks(talks, people, ["alex", "sam", "kim"], "and"))).toEqual(["b"]);
});

test("who only lists people inside the filter", () => {
  const row = filterTeamTalks(talks, people, ["alex", "sam"], "or").find((r) => r.talk.key === "b")!;
  expect(row.who.map((p) => p.id)).toEqual(["alex", "sam"]);
});

test("includeUnmatched appends the other talks after the matches", () => {
  expect(keys(filterTeamTalks(talks, people, ["alex", "sam"], "and", true))).toEqual(["b", "a", "c", "d"]);
  expect(keys(filterTeamTalks(talks, people, [], "or", true))).toEqual(["a", "b", "c", "d"]);
});
