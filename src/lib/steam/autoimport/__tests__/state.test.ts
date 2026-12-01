import { describe, expect, it } from "vitest";

import { canAcquire, countStates, steamMatchState } from "../state";

const base = {
  demoAvailability: "unknown",
  acquisitionState: "none",
  jobStatus: null,
  jobMatchId: null,
} as const;

describe("steamMatchState — every state backed by a stored fact", () => {
  it("never calls a match processed unless the pipeline produced a match", () => {
    expect(
      steamMatchState({
        ...base,
        acquisitionState: "submitted",
        jobStatus: "processed",
        jobMatchId: "m",
      }),
    ).toBe("processed");
    expect(
      steamMatchState({
        ...base,
        acquisitionState: "submitted",
        jobStatus: "processed",
        jobMatchId: null,
      }),
    ).toBe("processing_failed");
    expect(steamMatchState({ ...base, acquisitionState: "submitted", jobStatus: "pending" })).toBe(
      "queued",
    );
    expect(
      steamMatchState({ ...base, acquisitionState: "submitted", jobStatus: "processing" }),
    ).toBe("processing");
    expect(steamMatchState({ ...base, acquisitionState: "submitted", jobStatus: "failed" })).toBe(
      "processing_failed",
    );
    expect(
      steamMatchState({ ...base, acquisitionState: "submitted", jobStatus: "blocked_raw_audit" }),
    ).toBe("processing_failed");
    expect(
      steamMatchState({ ...base, acquisitionState: "submitted", jobStatus: "cancelled" }),
    ).toBe("cancelled");
  });

  it("availability is only what Steam showed", () => {
    expect(steamMatchState(base)).toBe("found");
    expect(steamMatchState({ ...base, demoAvailability: "available" })).toBe("demo_available");
    expect(steamMatchState({ ...base, demoAvailability: "unavailable" })).toBe("no_demo");
    expect(
      steamMatchState({ ...base, demoAvailability: "available", acquisitionState: "failed" }),
    ).toBe("acquisition_failed");
  });

  it("acquisition is allowed only for available or failed demos", () => {
    expect(canAcquire("demo_available")).toBe(true);
    expect(canAcquire("acquisition_failed")).toBe(true);
    for (const s of [
      "found",
      "no_demo",
      "queued",
      "processing",
      "processed",
      "processing_failed",
      "cancelled",
    ] as const) {
      expect(canAcquire(s)).toBe(false);
    }
    expect(countStates(["found", "found", "processed"])).toMatchObject({
      found: 2,
      processed: 1,
      queued: 0,
    });
  });
});
