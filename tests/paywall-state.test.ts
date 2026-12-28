import { describe, expect, test } from "bun:test";
import { nextPaywall, shouldCheckPaywall } from "../src/lib/paywall";

const member = { member: true, admin: false, name: "Alex" };
const admin = { member: false, admin: true, name: null };
const both = { member: true, admin: true, name: "Alex" };
const loggedOut = { member: false, admin: false, name: null };

describe("shouldCheckPaywall", () => {
  test("only for a member session without admin", () => {
    expect(shouldCheckPaywall(member)).toBe(true);
    expect(shouldCheckPaywall(admin)).toBe(false);
    expect(shouldCheckPaywall(both)).toBe(false);
    expect(shouldCheckPaywall(loggedOut)).toBe(false);
    expect(shouldCheckPaywall(null)).toBe(false);
  });
});

describe("nextPaywall", () => {
  test("member: follows /api/me, on and off", () => {
    expect(nextPaywall(false, member, { ok: true, paywall: true })).toBe(true);
    expect(nextPaywall(true, member, { ok: true, paywall: false })).toBe(false);
  });

  test("admin sessions never see it", () => {
    expect(nextPaywall(true, admin, { ok: true, paywall: true })).toBe(false);
    expect(nextPaywall(true, both, { ok: true, paywall: true })).toBe(false);
  });

  test("no session: hidden", () => {
    expect(nextPaywall(true, null, { ok: true, paywall: true })).toBe(false);
    expect(nextPaywall(true, loggedOut, { ok: false })).toBe(false);
  });

  test("a failed fetch keeps the previous state", () => {
    expect(nextPaywall(true, member, { ok: false })).toBe(true);
    expect(nextPaywall(false, member, { ok: false })).toBe(false);
  });
});
