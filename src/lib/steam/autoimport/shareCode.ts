/**
 * STEAM AUTO-IMPORT — Match Sharing Code codec (pure, isomorphic).
 *
 * A Match Sharing Code ("CSGO-xxxxx-xxxxx-xxxxx-xxxxx-xxxxx") identifies ONE official match and is
 * the cursor of `ICSGOPlayers_730/GetNextMatchSharingCode`. It is not a credential: it carries the
 * match id, the outcome/reservation id and the GOTV port (18 bytes, base-57, little-endian fields).
 * It never grants access to an account; the Game Authentication Code does (see historyApi).
 *
 * Format follows the public algorithm used by CS:GO/CS2 tooling (e.g. akiver/csgo-sharecode):
 * remove the "CSGO-" prefix and dashes, read the 25 characters in REVERSE as a base-57 number over
 * DICTIONARY, write it as 18 big-endian bytes, then read matchId = bytes[0..8], reservationId =
 * bytes[8..16] and tvPort = bytes[16..18], each little-endian.
 */

const DICTIONARY = "ABCDEFGHJKLMNOPQRSTUVWXYZabcdefhijkmnopqrstuvwxyz23456789";
const BASE = BigInt(DICTIONARY.length); // 57n

/** Canonical shape: "CSGO-" + 5 groups of 5 dictionary characters. */
export const SHARE_CODE_RE = new RegExp(`^CSGO(?:-[${DICTIONARY}]{5}){5}$`);

export interface DecodedShareCode {
  /** 64-bit match id, as a decimal string (never a JS number: it does not fit). */
  matchId: string;
  /** 64-bit outcome/reservation id, decimal string. */
  reservationId: string;
  /** GOTV port (16 bits). */
  tvPort: number;
}

export function isShareCode(value: unknown): value is string {
  return typeof value === "string" && SHARE_CODE_RE.test(value);
}

function leBytesToBigInt(bytes: number[]): bigint {
  let v = 0n;
  for (let i = bytes.length - 1; i >= 0; i--) v = (v << 8n) | BigInt(bytes[i]!);
  return v;
}

function bigIntToLeBytes(value: bigint, length: number): number[] {
  const out: number[] = [];
  let v = value;
  for (let i = 0; i < length; i++) {
    out.push(Number(v & 0xffn));
    v >>= 8n;
  }
  if (v !== 0n) throw new RangeError("value does not fit");
  return out;
}

/** Decodes a share code; null when it is not a well-formed code. */
export function decodeShareCode(code: string): DecodedShareCode | null {
  if (!isShareCode(code)) return null;
  const chars = code.slice(5).replace(/-/g, "").split("").reverse();
  let big = 0n;
  for (const c of chars) big = big * BASE + BigInt(DICTIONARY.indexOf(c));
  // 18 big-endian bytes.
  const bytes: number[] = new Array(18).fill(0);
  let v = big;
  for (let i = 17; i >= 0; i--) {
    bytes[i] = Number(v & 0xffn);
    v >>= 8n;
  }
  if (v !== 0n) return null; // more than 18 bytes: not a real share code
  return {
    matchId: leBytesToBigInt(bytes.slice(0, 8)).toString(),
    reservationId: leBytesToBigInt(bytes.slice(8, 16)).toString(),
    tvPort: Number(leBytesToBigInt(bytes.slice(16, 18))),
  };
}

/** Encodes the three fields back into a share code (used by tests and fixtures only). */
export function encodeShareCode(d: DecodedShareCode): string {
  const bytes = [
    ...bigIntToLeBytes(BigInt(d.matchId), 8),
    ...bigIntToLeBytes(BigInt(d.reservationId), 8),
    ...bigIntToLeBytes(BigInt(d.tvPort), 2),
  ];
  let big = 0n;
  for (const b of bytes) big = (big << 8n) | BigInt(b);
  let code = "";
  for (let i = 0; i < 25; i++) {
    code += DICTIONARY[Number(big % BASE)];
    big /= BASE;
  }
  return `CSGO-${code.slice(0, 5)}-${code.slice(5, 10)}-${code.slice(10, 15)}-${code.slice(15, 20)}-${code.slice(20, 25)}`;
}

/** "CSGO-GADqf-…-TO2xK": enough to recognise a code in a report without repeating it whole. */
export function maskShareCode(code: string): string {
  return isShareCode(code) ? `${code.slice(0, 10)}-…-${code.slice(-5)}` : "invalid";
}
