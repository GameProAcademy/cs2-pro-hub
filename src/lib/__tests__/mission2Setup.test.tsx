import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { mandatoryTutorialFor, mergeProgress } from "@/components/academy/AcademyProvider";
import { processingSummary } from "@/components/onboarding/ProcessingOverlay";
import { canSendReport } from "@/components/support/BugReportForm";
import { isSetupAllowedPath } from "@/config/onboarding";
import { areaTutorialFor, TUTORIALS, validateRegistry } from "@/lib/academy/registry";
import type { DemoJobView } from "@/lib/pipeline.functions";
import { composePlatformDetails, PLATFORM_AREAS } from "@/lib/support/problemReport";
import { en } from "@/i18n/locales/en";
import { es } from "@/i18n/locales/es";
import { fr } from "@/i18n/locales/fr";
import { ptBR } from "@/i18n/locales/pt-BR";
import { ptPT } from "@/i18n/locales/pt-PT";

const read = (p: string) => readFileSync(resolve(p), "utf8");
const DICTS = [ptBR, en, es, fr, ptPT] as Array<Record<string, string>>;

const job = (over: Partial<DemoJobView>) =>
  ({
    jobId: "j",
    status: "processing",
    stage: "parse",
    errorCode: null,
    retryCount: 0,
    maxRetries: 3,
    matchId: null,
    demoAvailable: true,
    parserCurrent: true,
    supersededByJobId: null,
    map: null,
    fileName: "a.dem",
    queuedAt: "2026-12-07T10:00:00Z",
    attachmentState: "unattached",
    ...over,
  }) as DemoJobView;

describe("Mission 2 — processing overlay (server state only)", () => {
  const base = { activated: false, required: 3, validMatches: 0, counted: [] };
  it("appears once enough demos are in flight to reach 3", () => {
    expect(processingSummary(base, [job({ jobId: "a" }), job({ jobId: "b" })]).show).toBe(false);
    expect(
      processingSummary(base, [
        job({ jobId: "a" }),
        job({ jobId: "b" }),
        job({ jobId: "c", status: "pending" }),
      ]).show,
    ).toBe(true);
  });
  it("counts what the server already validated", () => {
    const s = processingSummary(
      {
        ...base,
        validMatches: 2,
        counted: [
          { matchId: "m1", map: "de_dust2", playedAt: "2026-12-01T00:00:00Z" },
          { matchId: "m2", map: "de_dust2", playedAt: "2026-12-01T00:00:00Z" },
        ],
      },
      [job({ jobId: "c" })],
    );
    expect(s.show).toBe(true);
    expect(s.active).toHaveLength(1);
  });
  it("steps aside when failures make 3 unreachable, and never shows once activated", () => {
    expect(
      processingSummary(base, [
        job({ jobId: "a" }),
        job({ jobId: "b", status: "failed", errorCode: "INVALID_DEMO" }),
      ]).show,
    ).toBe(false);
    expect(processingSummary({ ...base, activated: true }, [job({}), job({}), job({})]).show).toBe(
      false,
    );
  });
  it("has no close or cancel control and reads the real bar", () => {
    const src = read("src/components/onboarding/ProcessingOverlay.tsx");
    expect(src).not.toMatch(/onClose|aria-label=\{t\("acad\.close"\)\}|DialogClose/);
    expect(src).toContain("(valid / Math.max(1, data.required))");
    expect(src).not.toMatch(/setInterval/);
    // Missão 3 (F6): the onboarding uses its own mandatory choice (same server actions); the
    // frozen /upload component stays byte-identical.
    expect(src).toContain("<OnboardingIdentityChoice");
  });
});

describe("Mission 2 — mandatory tours", () => {
  const none = () => false;
  it("start only for new accounts, first steps on the Dashboard first", () => {
    expect(
      mandatoryTutorialFor({ pathname: "/dashboard", newAccount: false, completed: none }),
    ).toBeNull();
    expect(
      mandatoryTutorialFor({ pathname: "/dashboard", newAccount: true, completed: none })?.id,
    ).toBe("first-steps");
    expect(
      mandatoryTutorialFor({ pathname: "/matches", newAccount: true, completed: none }),
    ).toBeNull();
  });
  it("then each area on its first visit", () => {
    const first = (id: string) => id === "first-steps";
    expect(
      mandatoryTutorialFor({ pathname: "/matches", newAccount: true, completed: first })?.id,
    ).toBe("area-matches");
    expect(
      mandatoryTutorialFor({ pathname: "/matches/abc", newAccount: true, completed: first })?.id,
    ).toBe("area-match-room");
    expect(
      mandatoryTutorialFor({ pathname: "/player-dna", newAccount: true, completed: first })?.id,
    ).toBe("area-dna");
    expect(
      mandatoryTutorialFor({
        pathname: "/player-dna",
        newAccount: true,
        completed: (id) => id === "first-steps" || id === "area-dna",
      }),
    ).toBeNull();
  });
  it("covers every menu area", () => {
    for (const p of [
      "/matches",
      "/matches/x",
      "/analysis",
      "/player-dna",
      "/performance",
      "/evolution",
      "/maps",
      "/arsenal",
      "/training",
      "/coach",
      "/upload",
    ])
      expect(areaTutorialFor(p), p).not.toBeNull();
    expect(validateRegistry()).toEqual([]);
  });
  it("server progress wins, local fills the gaps", () => {
    const m = mergeProgress(
      {
        available: true,
        rows: [{ tutorialId: "first-steps", version: 2, step: 0, completed: true }],
      },
      { completed: {}, progress: { "area-dna": { version: 1, step: 1 } } },
    );
    expect(m.completed["first-steps"]).toBe(2);
    expect(m.progress["area-dna"]).toEqual({ version: 1, step: 1 });
  });
  it("tour texts exist in the 5 locales", () => {
    const keys = TUTORIALS.flatMap((t) => [
      t.titleKey,
      t.descriptionKey,
      ...t.steps.flatMap((s) => [s.titleKey, s.descriptionKey]),
    ]);
    for (const d of DICTS) for (const k of keys) expect(d[k], k).toBeTruthy();
  });
});

describe("Times — player area before activation (owner decision 2026-12-09)", () => {
  it("opens exactly the Times player pages, never the team tools", () => {
    for (const p of [
      "/team",
      "/team/",
      "/teams",
      "/teams/compare",
      "/team/invites",
      "/team/activate",
    ])
      expect(isSetupAllowedPath(p), p).toBe(true);
    for (const p of [
      "/team/lab",
      "/team/lab/abc",
      "/team/stats",
      "/team/matches",
      "/team/review",
      "/team/coach",
      "/team/opponents",
      "/team/calendar",
      "/team/recruit",
      "/team/scout",
      "/matches",
      "/dashboard",
    ])
      expect(isSetupAllowedPath(p), p).toBe(false);
  });
});

describe("Mission 2 — Tutorial e Suporte", () => {
  it("/academy redirects to /support, both allowed during setup", () => {
    expect(read("src/routes/_authenticated/academy.tsx")).toContain('redirect({ to: "/support"');
    expect(isSetupAllowedPath("/support")).toBe(true);
    expect(ptBR["acad.nav"]).toBe("Tutorial e Suporte");
  });
  it("bug report uses the existing reports system, sanitized", () => {
    const fn = read("src/lib/support/support.functions.ts");
    expect(fn).toContain("claim_platform_problem_report");
    expect(fn).toContain("SUPPORT_REPORT_RECIPIENT");
    const d = composePlatformDetails({
      title: "Coach travou",
      description: "Depois de enviar, token=abcdefghijklmnop e email player@example.com",
    })!;
    expect(d).toContain("Título:\nCoach travou");
    expect(d).not.toContain("player@example.com");
    expect(d).not.toContain("abcdefghijklmnop");
    expect(composePlatformDetails({ title: "", description: "x" })).toBeNull();
    expect(canSendReport({ title: "ab", description: "1234567890" })).toBe(false);
    expect(canSendReport({ title: "abc", description: "1234567890" })).toBe(true);
    for (const d2 of DICTS)
      for (const a of PLATFORM_AREAS) expect(d2[`sup.area.${a}`], a).toBeTruthy();
  });
  it("progress table and platform reports migration is additive, RLS own rows", () => {
    const sql = read("supabase/migrations/20261207150000_m2_tutorials_and_platform_reports.sql");
    expect(sql).toContain("ENABLE ROW LEVEL SECURITY");
    expect(sql).toContain("USING (user_id = auth.uid())");
    expect(sql).toMatch(
      /REVOKE ALL ON FUNCTION public\.claim_platform_problem_report[\s\S]*FROM PUBLIC, anon, authenticated/,
    );
  });
});

describe("Mission 2 — full-screen setup", () => {
  it("is not a floating card and keeps the user inside the flow", () => {
    const src = read("src/components/onboarding/PlayerInitialization.tsx");
    expect(src).toContain("data-setup-fullscreen");
    expect(src).not.toContain('to="/steam-import"');
    expect(src).toMatch(/onGo\(steamLinked \? "extension" : "steam"\)/);
  });
});
