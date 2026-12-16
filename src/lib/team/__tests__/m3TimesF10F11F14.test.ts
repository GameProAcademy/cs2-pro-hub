import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { dictionaries } from "@/i18n/config";

const read = (p: string) => readFileSync(p, "utf8");
const LOCALES = ["pt-BR", "pt-PT", "en", "es", "fr"] as const;
const tr = (l: (typeof LOCALES)[number], k: string) =>
  (dictionaries[l] as Record<string, string>)[k];
const MIG = read("supabase/migrations/20261209090000_team_change_outbox.sql");

describe("Missão 3 · F10 — calendar redesign and upcoming matches", () => {
  const cal = read("src/components/team/TeamCalendar.tsx");
  it("month and week views, filters, upcoming list, staff-only creation", () => {
    for (const s of [
      "data-cal-month",
      "data-cal-week",
      "data-cal-filters",
      "data-cal-upcoming",
      "data-event-create",
    ])
      expect(cal).toContain(s);
    expect(cal).toMatch(/\{staff \? \(\s*<button/);
    expect(cal).toContain("firstDayOfWeek(intlTag)");
  });
  it("server range is bounded (≤ 62 days) and member-only (RLS read policy)", () => {
    const fns = read("src/lib/team/teamOpponents.functions.ts");
    expect(fns).toContain("62 * 86_400_000");
    expect(
      read("supabase/migrations/20261209030000_team_t14_t15_opponents_calendar.sql"),
    ).toContain("USING (public.is_team_member(team_id) OR public.is_admin_master(auth.uid()))");
  });
  it("dashboard shows 'Próximos eventos' (every kind) with countdown and an empty state", () => {
    // VGL team profile (2026-12-10): "Próximas partidas" became "Próximos eventos" — all kinds.
    const dash = read("src/components/team/TeamDashboard.tsx");
    expect(dash).not.toContain('kinds: new Set(["match"])');
    expect(dash).toContain("m3.dash.nextEventsEmpty");
    expect(read("src/routes/_authenticated/team.index.tsx")).toContain("<UpcomingEvents");
    for (const l of LOCALES) expect(tr(l, "m3.dash.nextEvents")).toBeTruthy();
  });
});

describe("Missão 3 · F11 — team change notifications", () => {
  it("one outbox, fixed catalog, author excluded, idempotent keys, cron dispatch", () => {
    expect(MIG).toContain(
      "REVOKE ALL ON public.team_change_outbox FROM PUBLIC, anon, authenticated",
    );
    expect(MIG).toContain("m.user_id IS DISTINCT FROM _o.actor_user_id");
    expect(MIG).toContain("'idempotency_key', 'teamchg:' || _o.id || ':' || _u");
    expect(MIG).toContain("dedupe_key text NOT NULL UNIQUE");
    expect(MIG).toContain("cron.schedule('team-change-dispatch', '* * * * *'");
  });
  it("every catalog event has a title and a body in the five locales", () => {
    const events = [
      ...MIG.matchAll(/'(member_[a-z_]+|profile_updated|event_[a-z]+|board_created)'/g),
    ].map((m) => m[1]!);
    const catalog = [...new Set(events)];
    expect(catalog.length).toBeGreaterThanOrEqual(9);
    for (const e of catalog)
      for (const l of LOCALES) {
        expect(tr(l, `team.notify.${e}.title`), `${e} ${l}`).toBeTruthy();
        expect(tr(l, `team.notify.${e}.body`), `${e} ${l}`).toMatch(/\{(team|subject)\}/);
      }
  });
});

describe("Missão 3 · F14 — team dashboard and G3 explanation", () => {
  const dash = read("src/components/team/TeamDashboard.tsx");
  it("hero with the team's real logo and members' real photos (signed server-side)", () => {
    expect(dash).toContain("url={team.logoUrl}");
    expect(read("src/components/team/TeamRoster.tsx")).toContain("url={m.avatarUrl}");
    const core = read("src/lib/team/teamCore.functions.ts");
    // W3: signed server-side through the Storage/R2 switch (Supabase in Lovable, R2 on the Worker).
    expect(core).toContain("compatSignedUrl(admin, bucket, path, 600)");
    const view = core.slice(
      core.indexOf("export interface TeamMemberView"),
      core.indexOf("export const getMyTeam = createServerFn"),
    );
    expect(view).not.toMatch(/Path|user_id|userId|steamId:/);
  });
  it("entry animations: IntersectionObserver, off under reduced motion", () => {
    const hook = read("src/hooks/useReveal.ts");
    expect(hook).toContain("new IntersectionObserver(");
    expect(hook).toContain("prefers-reduced-motion: reduce");
    expect(hook).toContain("io.disconnect()");
  });
  it("G3 explainer: 4 steps, what it does not do, requirements; on dashboard and settings", () => {
    expect(dash).toMatch(/G3_STEPS = \[/);
    expect(dash).toContain("data-g3-not");
    expect(dash).toContain("data-g3-req");
    expect(read("src/routes/_authenticated/team.index.tsx")).toContain("<TeamG3Explainer");
    expect(read("src/components/team/TeamSettings.tsx")).toContain("<TeamG3Explainer compact />");
    for (const l of LOCALES) {
      expect(tr(l, "m3.g3.title")).toMatch(/^G3 — /);
      for (const k of ["step1.t", "step4.b", "not1", "not4", "req1", "req3"])
        expect(tr(l, `m3.g3.${k}`)).toBeTruthy();
    }
    expect(tr("pt-BR", "m3.g3.title")).toBe("G3 — Distribuição Inteligente de Demos do Time");
  });
});
