import { describe, expect, it } from "vitest";

import { isSetupAllowedPath, REQUIRED_VALID_MATCHES } from "@/config/onboarding";
import { placeCard, isVisibleRect } from "@/lib/academy/geometry";
import { resumeIndex, TUTORIALS, validateRegistry } from "@/lib/academy/registry";
import {
  countValidMatches,
  decideActivation,
  onboardingStage,
  onboardingStateOf,
} from "@/lib/onboarding/activation";
import { ONBOARDING_EVENTS, onboardingEventRecord } from "@/lib/onboarding/events";
import { buildSlots, firstOpenStep } from "@/lib/onboarding/setupModel";
import { fileKey, nextToStart, type UploadItem } from "@/lib/onboarding/uploadQueue";
import type { DemoJobView } from "@/lib/pipeline.functions";
import { en } from "@/i18n/locales/en";
import { es } from "@/i18n/locales/es";
import { fr } from "@/i18n/locales/fr";
import { ptBR } from "@/i18n/locales/pt-BR";
import { ptPT } from "@/i18n/locales/pt-PT";

const CUTOFF = "2026-12-04T04:00:00.000Z";
const demo = (id: string) => ({ matchId: id, source: "demo" });

describe("activation rules (server decision, pure)", () => {
  it("requires 3 by default", () => expect(REQUIRED_VALID_MATCHES).toBe(3));

  it("counts unique demo matches only (never FACEIT-listed, never duplicates)", () => {
    expect(
      countValidMatches([demo("a"), demo("a"), { matchId: "b", source: "faceit" }, demo("c")]),
    ).toBe(2);
  });

  it("gates a new account until 3 valid matches", () => {
    const base = {
      accountCreatedAt: "2026-12-05T00:00:00Z",
      gateEffectiveAt: CUTOFF,
      isAdmin: false,
      required: 3,
    };
    expect(decideActivation({ ...base, matches: [demo("a"), demo("b")] })).toMatchObject({
      activated: false,
      reason: "PENDING",
      validMatches: 2,
    });
    expect(decideActivation({ ...base, matches: [demo("a"), demo("b"), demo("c")] })).toMatchObject(
      { activated: true, reason: "MATCHES" },
    );
    // 3 uploads of the same demo are 1 match.
    expect(
      decideActivation({ ...base, matches: [demo("a"), demo("a"), demo("a")] }).activated,
    ).toBe(false);
  });

  it("grandfathers accounts created before the cutoff and never gates admins", () => {
    expect(
      decideActivation({
        accountCreatedAt: "2026-11-01T00:00:00Z",
        gateEffectiveAt: CUTOFF,
        isAdmin: false,
        matches: [],
        required: 3,
      }).reason,
    ).toBe("GRANDFATHERED");
    expect(
      decideActivation({
        accountCreatedAt: "2026-12-10T00:00:00Z",
        gateEffectiveAt: CUTOFF,
        isAdmin: true,
        matches: [],
        required: 3,
      }).reason,
    ).toBe("ADMIN");
  });

  it("treats an unknown creation date as a new (gated) account", () => {
    expect(
      decideActivation({
        accountCreatedAt: null,
        gateEffectiveAt: CUTOFF,
        isAdmin: false,
        matches: [],
        required: 3,
      }).activated,
    ).toBe(false);
  });

  it("maps pipeline states without inventing a second state machine", () => {
    expect(onboardingStateOf("pending", "x")).toBe("QUEUED");
    expect(onboardingStateOf("processing", "x")).toBe("PROCESSING");
    expect(onboardingStateOf("completed", "completed")).toBe("PROCESSED_VALID");
    expect(onboardingStateOf("completed", "identity_pending")).toBe("IDENTITY_PENDING");
    expect(onboardingStateOf("failed", "invalid_file")).toBe("INVALID");
    expect(onboardingStateOf("failed", "quarantined")).toBe("REJECTED");
    expect(onboardingStateOf("failed", "something_else")).toBe("FAILED");
  });

  it("derives the stage", () => {
    const pending = { activated: false, reason: "PENDING" as const, required: 3, validMatches: 1 };
    expect(onboardingStage(pending, ["PROCESSED_VALID", "UPLOAD_PENDING", "UPLOAD_PENDING"])).toBe(
      "WAITING_FOR_MATCHES",
    );
    expect(onboardingStage(pending, ["PROCESSED_VALID", "PROCESSING", "UPLOAD_PENDING"])).toBe(
      "PROCESSING_MATCHES",
    );
    expect(
      onboardingStage({ activated: true, reason: "MATCHES", required: 3, validMatches: 3 }, []),
    ).toBe("COMPLETED");
  });
});

describe("setup gate paths", () => {
  it("allows the setup pages and blocks the analysis pages", () => {
    for (const p of [
      "/setup",
      "/profile",
      "/connected-accounts",
      "/upload",
      "/steam-import",
      "/academy",
      "/notifications",
      "/admin/users",
      "/setup/",
    ])
      expect(isSetupAllowedPath(p), p).toBe(true);
    for (const p of [
      "/dashboard",
      "/matches",
      "/matches/abc",
      "/analysis",
      "/player-dna",
      "/performance",
      "/evolution",
      "/maps",
      "/arsenal",
      "/replay",
      "/duels",
      "/deaths",
      "/moments",
      "/rounds",
      "/utility",
      "/coach",
      "/training",
      "/goals",
      "/setupx",
    ])
      expect(isSetupAllowedPath(p), p).toBe(false);
  });
});

describe("setup model", () => {
  const s = {
    started: true,
    steamLinked: false,
    faceitLinked: false,
    extensionReady: false,
    skipped: {},
  };
  it("resumes at the first open step", () => {
    expect(firstOpenStep({ ...s, started: false })).toBe("welcome");
    expect(firstOpenStep(s)).toBe("steam");
    expect(firstOpenStep({ ...s, steamLinked: true })).toBe("faceit");
    expect(firstOpenStep({ ...s, skipped: { steam: true, faceit: true } })).toBe("extension");
    expect(
      firstOpenStep({ ...s, steamLinked: true, faceitLinked: true, extensionReady: true }),
    ).toBe("matches");
  });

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
      queuedAt: "2026-12-04T10:00:00Z",
      attachmentState: "unattached",
      ...over,
    }) as DemoJobView;

  it("fills 3 slots: counted first, then open jobs, never a counted match twice", () => {
    const slots = buildSlots(
      {
        required: 3,
        counted: [{ matchId: "m1", map: "de_dust2", playedAt: "2026-12-01T00:00:00Z" }],
      },
      [
        job({ jobId: "j1", matchId: "m1", status: "processed" }),
        job({ jobId: "j2" }),
        job({ jobId: "j3", supersededByJobId: "j4" }),
      ],
    );
    expect(slots.map((x) => x.state)).toEqual(["PROCESSED_VALID", "PROCESSING", "UPLOAD_PENDING"]);
  });
});

describe("multi-demo queue", () => {
  const item = (key: string, phase: UploadItem["phase"]): UploadItem => ({
    key,
    name: key,
    size: 1,
    phase,
    percent: 0,
    error: null,
    duplicate: null,
  });
  it("never runs more than the concurrency", () => {
    expect(
      nextToStart([item("a", "uploading"), item("b", "waiting"), item("c", "waiting")], 2).map(
        (i) => i.key,
      ),
    ).toEqual(["b"]);
    expect(
      nextToStart([item("a", "uploading"), item("b", "hashing"), item("c", "waiting")], 2),
    ).toEqual([]);
  });
  it("identifies the same file", () => {
    expect(fileKey({ name: "a.dem", size: 10, lastModified: 1 })).toBe(
      fileKey({ name: "a.dem", size: 10, lastModified: 1 }),
    );
  });
});

describe("telemetry", () => {
  it("keeps only allow-listed, safe fields", () => {
    const r = onboardingEventRecord("tutorial_started", {
      tutorialId: "first-steps",
      step: "76561198000000000 <x>",
      stepIndex: 2,
    } as never);
    expect(r).toMatchObject({ event: "tutorial_started", tutorialId: "first-steps", stepIndex: 2 });
    expect(r).not.toHaveProperty("step");
    expect(ONBOARDING_EVENTS).toContain("onboarding_activated");
  });
});

describe("guided academy registry", () => {
  it("is valid", () => expect(validateRegistry()).toEqual([]));
  it("detects duplicates", () => {
    const t = TUTORIALS[0]!;
    expect(validateRegistry([t, t]).length).toBeGreaterThan(0);
  });
  it("resumes progress only for the same version", () => {
    const t = TUTORIALS[0]!;
    expect(resumeIndex(t, { version: t.version, step: 2 })).toBe(2);
    expect(resumeIndex(t, { version: t.version + 1, step: 2 })).toBe(0);
    expect(resumeIndex(t, { version: t.version, step: 999 })).toBe(0);
  });
  it("has a first-steps tutorial started on activation", () => {
    expect(TUTORIALS.find((t) => t.requiredForActivation)?.id).toBe("first-steps");
  });
  it("has every tutorial text in the 5 locales", () => {
    const keys = TUTORIALS.flatMap((t) => [
      t.titleKey,
      t.descriptionKey,
      ...t.steps.flatMap((s) => [s.titleKey, s.descriptionKey]),
    ]);
    for (const dict of [ptBR, en, es, fr, ptPT] as Array<Record<string, string>>)
      for (const k of keys) expect(dict[k], k).toBeTruthy();
  });
});

describe("spotlight geometry", () => {
  const vp = { width: 1024, height: 768 };
  it("places the card below, then above, inside the viewport", () => {
    expect(
      placeCard({ top: 100, left: 50, width: 100, height: 40 }, { width: 300, height: 200 }, vp),
    ).toEqual({ top: 154, left: 50 });
    expect(
      placeCard({ top: 700, left: 900, width: 100, height: 40 }, { width: 300, height: 200 }, vp)
        .top,
    ).toBe(486);
    expect(
      placeCard({ top: 700, left: 900, width: 100, height: 40 }, { width: 300, height: 200 }, vp)
        .left,
    ).toBe(716);
  });
  it("treats empty rects as invisible", () => {
    expect(isVisibleRect({ width: 0, height: 10 })).toBe(false);
  });
});
