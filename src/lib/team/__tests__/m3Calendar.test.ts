import { describe, expect, it } from "vitest";

import {
  addDays,
  countdown,
  dayKey,
  eventsByDay,
  firstDayOfWeek,
  monthGrid,
  upcoming,
  weekDays,
  CALENDAR_KINDS,
  type CalendarEvent,
} from "@/lib/team/teamCalendar";

const ev = (
  id: string,
  kind: CalendarEvent["kind"],
  startsAt: string,
  endsAt: string | null = null,
) => ({
  id,
  kind,
  title: id,
  startsAt,
  endsAt,
});

describe("Missão 3 · F10 — calendar logic", () => {
  it("week starts by the locale's CLDR week data (Sunday: BR, US, PT; Monday: ES, FR)", () => {
    for (const t of ["pt-BR", "en-US", "pt-PT"]) expect(firstDayOfWeek(t)).toBe(0);
    for (const t of ["es-ES", "fr-FR"]) expect(firstDayOfWeek(t)).toBe(1);
  });
  it("month grid: 42 days, first cell on the week start, month days flagged", () => {
    const g = monthGrid(2026, 11, 1); // December 2026, Monday start (Dec 1 is a Tuesday)
    expect(g).toHaveLength(42);
    expect(g[0]).toEqual({ key: "2026-11-30", day: 30, inMonth: false });
    expect(g[1]).toEqual({ key: "2026-12-01", day: 1, inMonth: true });
    expect(g.filter((d) => d.inMonth)).toHaveLength(31);
    expect(monthGrid(2026, 11, 0)[0]!.key).toBe("2026-11-29");
  });
  it("week days and day shifts across months/years", () => {
    expect(weekDays("2026-12-31", 1)).toEqual([
      "2026-12-28",
      "2026-12-29",
      "2026-12-30",
      "2026-12-31",
      "2027-01-01",
      "2027-01-02",
      "2027-01-03",
    ]);
    expect(addDays("2026-02-28", 1)).toBe("2026-03-01");
  });
  it("events land on the viewer's local day and respect category filters", () => {
    const list = [
      ev("a", "match", "2026-12-10T01:30:00Z"),
      ev("b", "practice", "2026-12-10T20:00:00Z"),
    ];
    const sp = eventsByDay(list, new Set(CALENDAR_KINDS), "America/Sao_Paulo");
    expect(sp.get("2026-12-09")!.map((e) => e.id)).toEqual(["a"]); // 22:30 on the 9th in São Paulo
    expect(dayKey(new Date("2026-12-10T01:30:00Z"), "Europe/Lisbon")).toBe("2026-12-10");
    const only = eventsByDay(list, new Set(["practice"] as const), "UTC");
    expect([...only.values()].flat().map((e) => e.id)).toEqual(["b"]);
  });
  it("upcoming excludes finished events and keeps an event that is running", () => {
    const now = Date.parse("2026-12-09T12:00:00Z");
    const list = [
      ev("past", "match", "2026-12-08T12:00:00Z", "2026-12-08T14:00:00Z"),
      ev("live", "match", "2026-12-09T11:00:00Z", "2026-12-09T13:00:00Z"),
      ev("next", "practice", "2026-12-10T12:00:00Z"),
    ];
    expect(upcoming(list, now).map((e) => e.id)).toEqual(["live", "next"]);
    expect(upcoming(list, now, { kinds: new Set(["match"] as const) }).map((e) => e.id)).toEqual([
      "live",
    ]);
  });
  it("countdown", () => {
    const now = Date.parse("2026-12-09T12:00:00Z");
    expect(countdown("2026-12-11T15:30:00Z", null, now)).toEqual({
      state: "soon",
      days: 2,
      hours: 3,
      minutes: 30,
    });
    expect(countdown("2026-12-09T11:00:00Z", "2026-12-09T13:00:00Z", now)).toEqual({
      state: "live",
    });
  });
});
