import { expect, test } from "bun:test";
import { cleanPreferences } from "../shared/types";

test("cleanPreferences keeps only known boolean keys", () => {
  expect(cleanPreferences({ teamShowFreeTime: false, showUnselected: true, evil: true, teamShowUnselected: "yes" })).toEqual({
    teamShowFreeTime: false,
    showUnselected: true,
  });
});

test("cleanPreferences tolerates junk", () => {
  expect(cleanPreferences(null)).toEqual({});
  expect(cleanPreferences("x")).toEqual({});
  expect(cleanPreferences([true])).toEqual({});
});
