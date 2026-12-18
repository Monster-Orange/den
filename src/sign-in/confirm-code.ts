import { randomInt } from "crypto";

export const PAIR_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

export const CONFIRM_CODE_LEN = 8;

export function newConfirmCode(
  rand: (n: number) => number = randomInt,
): string {
  let s = "";
  for (let i = 0; i < CONFIRM_CODE_LEN; i++) s += PAIR_ALPHABET[rand(32)];
  return `${s.slice(0, 4)}-${s.slice(4)}`;
}

export function normalizeConfirmCode(input: string): string | null {
  const s = String(input ?? "")
    .toUpperCase()
    .replace(/[\s-]/g, "")
    .replace(/O/g, "0")
    .replace(/[IL]/g, "1");
  if (s.length !== CONFIRM_CODE_LEN) return null;
  for (const c of s) if (!PAIR_ALPHABET.includes(c)) return null;
  return s;
}

export { panes } from "./access-words.js";
