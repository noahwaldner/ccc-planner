import { expect, test } from "bun:test";
import { favouriteSubset } from "../shared/types";

test("favouriteSubset keeps only picked talks, in pick order", () => {
  expect(favouriteSubset([1, 2, 3], [3, 1])).toEqual([1, 3]);
});

test("favouriteSubset drops stars without a pick and duplicates", () => {
  expect(favouriteSubset([], ["a"])).toEqual([]);
  expect(favouriteSubset(["a"], ["a", "a", "gone"])).toEqual(["a"]);
});

test("favouriteSubset matches string and number ids", () => {
  // The app sends event_ids back exactly as they came in, so both forms must line up.
  expect(favouriteSubset([7, "8"], ["7"])).toEqual([7]);
  expect(favouriteSubset([7, "8"], [7, 8])).toEqual([7, "8"]);
});
