import { describe, expect, test } from "bun:test";
import { formatCode, isValidCode, LOGIN_KEY_LENGTH, normalizeCode, randomCode } from "../shared/codes";

describe("codes", () => {
  test("random codes are valid and unique", () => {
    const codes = new Set(Array.from({ length: 1000 }, () => randomCode(LOGIN_KEY_LENGTH)));
    expect(codes.size).toBe(1000);
    for (const c of codes) expect(isValidCode(c, LOGIN_KEY_LENGTH)).toBe(true);
  });

  test("normalization forgives case, dashes and look-alike characters", () => {
    expect(normalizeCode("abcd-efgh ijkm-npqr")).toBe("ABCDEFGH1JKMNPQR");
    expect(normalizeCode("O0Il")).toBe("0011");
  });

  test("format groups by four", () => {
    expect(formatCode("ABCDEFGHJKMNPQRS")).toBe("ABCD-EFGH-JKMN-PQRS");
  });
});
