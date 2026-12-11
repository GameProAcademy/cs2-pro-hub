/**
 * VGL 5.2 (2) + PX 2.0: part of the day for the Dashboard greeting, from the viewer's own clock
 * (never the server's). Called only after mount, so the server never guesses the time zone.
 *
 *   05:00–11:59 morning 🌅 · 12:00–17:59 afternoon ☀️ · 18:00–23:59 evening 🌙 · 00:00–04:59 night 🌌
 */
export type DayPeriod = "morning" | "afternoon" | "evening" | "night";

export function dayPeriod(hour: number): DayPeriod {
  if (hour >= 5 && hour < 12) return "morning";
  if (hour >= 12 && hour < 18) return "afternoon";
  if (hour >= 18) return "evening";
  return "night";
}

/** Widely supported Unicode emoji (no new code points, no ZWJ sequences). */
export const PERIOD_EMOJI: Record<DayPeriod, string> = {
  morning: "\u{1F305}", // 🌅
  afternoon: "☀️", // ☀️
  evening: "\u{1F319}", // 🌙
  night: "\u{1F30C}", // 🌌
};

const BOUNDARIES = [0, 5, 12, 18, 24];

/** Pure: milliseconds until the next period boundary (local time), for ONE timeout. */
export function msUntilNextPeriod(now: Date): number {
  const h = now.getHours();
  const next = BOUNDARIES.find((b) => b > h) ?? 24;
  const target = new Date(now);
  target.setHours(next, 0, 0, 0);
  return Math.max(1000, target.getTime() - now.getTime() + 500);
}
