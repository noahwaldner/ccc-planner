/**
 * Crockford base32 (no I, L, O, U) keeps codes readable and easy to type on a phone.
 */
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/** Login code = 10-char secret key + 6-char HMAC checksum, shown as XXXX-XXXX-XXXX-XXXX. */
export const LOGIN_KEY_LENGTH = 10;
export const LOGIN_CHECK_LENGTH = 6;
export const LOGIN_CODE_LENGTH = LOGIN_KEY_LENGTH + LOGIN_CHECK_LENGTH;
export const USER_ID_LENGTH = 12;

export function randomCode(length: number): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = "";
  for (const b of bytes) out += ALPHABET[b & 31];
  return out;
}

/** Map raw bytes onto the alphabet (used for the checksum part). */
export function bytesToCode(bytes: Uint8Array, length: number): string {
  let out = "";
  for (let i = 0; i < length; i++) out += ALPHABET[bytes[i] & 31];
  return out;
}

/** Canonical form: uppercase, no separators, ambiguous characters mapped. */
export function normalizeCode(input: string): string {
  return input
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, "")
    .replace(/[IL]/g, "1")
    .replace(/O/g, "0")
    .replace(/U/g, "V");
}

export function isValidCode(code: string, length: number): boolean {
  if (code.length !== length) return false;
  for (const c of code) if (!ALPHABET.includes(c)) return false;
  return true;
}

/** "ABCDEFGHJKMNPQRS" -> "ABCD-EFGH-JKMN-PQRS" */
export function formatCode(code: string): string {
  return code.match(/.{1,4}/g)?.join("-") ?? code;
}
