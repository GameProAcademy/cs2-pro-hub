/**
 * VGL 5.2 (2): part of the day for the Dashboard greeting, from the viewer's own clock.
 * Called only after mount, so the server never guesses the player's time zone.
 */
export type DayPeriod = "morning" | "afternoon" | "evening";

export function dayPeriod(hour: number): DayPeriod {
  if (hour >= 5 && hour < 12) return "morning";
  if (hour >= 12 && hour < 18) return "afternoon";
  return "evening";
}
