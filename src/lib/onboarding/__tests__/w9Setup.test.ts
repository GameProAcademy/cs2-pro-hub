import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { processingSummary } from "@/components/onboarding/ProcessingOverlay";
import { NOT_COUNTED_STATES, setupShortage } from "@/lib/onboarding/activation";

describe("W9 — Player Initialization", () => {
  it("says exactly how many more matches are needed", () => {
    const data = { validMatches: 2, required: 3 };
    expect(setupShortage(data, { REJECTED: 1 })).toEqual({ failed: 1, need: 1 });
    expect(setupShortage(data, { REJECTED: 1, QUEUED: 1 })).toEqual({ failed: 1, need: 0 });
    expect(setupShortage({ validMatches: 0, required: 3 }, { INVALID: 1, FAILED: 2 })).toEqual({
      failed: 3,
      need: 3,
    });
  });

  it("treats invalid, held and failed demos as not counted", () => {
    expect([...NOT_COUNTED_STATES].sort()).toEqual(["FAILED", "INVALID", "REJECTED"]);
  });

  it("opens the processing overlay while the demos are still uploading", () => {
    const data = { activated: false, validMatches: 0, required: 3, counted: [] };
    expect(processingSummary(data, []).show).toBe(false);
    expect(processingSummary(data, [], 2).show).toBe(false);
    expect(processingSummary(data, [], 3).show).toBe(true);
    expect(processingSummary({ ...data, activated: true }, [], 3).show).toBe(false);
  });

  it("each optional step starts with its own skip state (no carry-over from the previous step)", () => {
    const src = readFileSync("src/components/onboarding/PlayerInitialization.tsx", "utf8");
    expect(src).toMatch(/<ConnectStep[\s\S]{0,200}key="steam"[\s\S]{0,40}kind="steam"/);
    expect(src).toMatch(/<ConnectStep[\s\S]{0,200}key="faceit"[\s\S]{0,40}kind="faceit"/);
  });
});
