/**
 * VGL 5.3 (9): password strength for the sign-up meter. Purely advisory: the only hard rule is
 * MIN_PASSWORD_LENGTH (the same one the form and the auth provider enforce).
 * Score 0–4: 0 = below the minimum; then +1 for each of length ≥ 10, mixed case, a digit,
 * a symbol (capped at 4), and a password made of a single repeated character stays at 1.
 */
import { MIN_PASSWORD_LENGTH } from "@/lib/auth";

export type PasswordLevel = "empty" | "tooShort" | "weak" | "fair" | "good" | "strong";

export function passwordScore(pw: string): number {
  if (pw.length < MIN_PASSWORD_LENGTH) return 0;
  if (/^(.)\1*$/.test(pw)) return 1;
  let s = 1;
  if (pw.length >= 10) s += 1;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) s += 1;
  if (/\d/.test(pw)) s += 1;
  if (/[^A-Za-z0-9]/.test(pw)) s += 1;
  return Math.min(4, s);
}

export function passwordLevel(pw: string): PasswordLevel {
  if (pw.length === 0) return "empty";
  const s = passwordScore(pw);
  if (s === 0) return "tooShort";
  return s <= 1 ? "weak" : s === 2 ? "fair" : s === 3 ? "good" : "strong";
}
