import { describe, expect, it } from "vitest";

import { deriveJobTimes, formatDurationMs, formatLocalDateTime } from "@/lib/pipeline/jobTimes";

/** Real row from the 16/12 audit (job 8422d4c2): duration_ms 95,481 is parser-only time. */
const REAL = {
  status: "processed",
  uploadedAt: "2026-12-14T21:21:13.000Z",
  jobCreatedAt: "2026-12-14T21:21:55.000Z",
  finishedAt: "2026-12-14T21:39:11.000Z",
};

describe("W3 card times", () => {
  it("processed: completion = finished_at, total = finished_at − job created_at (queue + processing)", () => {
    const t = deriveJobTimes(REAL);
    expect(t.completedAt?.toISOString()).toBe("2026-12-14T21:39:11.000Z");
    expect(t.uploadedAt?.toISOString()).toBe("2026-12-14T21:21:13.000Z");
    expect(t.endedAt).toBeNull();
    expect(t.totalDurationMs).toBe(17 * 60_000 + 16_000);
    expect(formatDurationMs(t.totalDurationMs)).toBe("17 min 16 s");
  });

  it("upload and completion are different instants and never swapped", () => {
    const t = deriveJobTimes(REAL);
    expect(t.uploadedAt!.getTime()).toBeLessThan(t.completedAt!.getTime());
  });

  it("failed / review: the end time is shown as ended, never as an analysis completion", () => {
    for (const status of ["failed", "blocked_raw_audit", "cancelled"]) {
      const t = deriveJobTimes({ ...REAL, status });
      expect(t.completedAt).toBeNull();
      expect(t.endedAt?.toISOString()).toBe(REAL.finishedAt);
      expect(t.totalDurationMs).toBeNull();
    }
  });

  it("in progress: no completion and no duration", () => {
    const t = deriveJobTimes({ ...REAL, status: "processing", finishedAt: null });
    expect(t.completedAt).toBeNull();
    expect(t.totalDurationMs).toBeNull();
  });

  it("old rows: missing or invalid timestamps stay unknown (nothing estimated)", () => {
    const t = deriveJobTimes({ status: "processed", finishedAt: "not-a-date", uploadedAt: null });
    expect(t).toEqual({
      uploadedAt: null,
      completedAt: null,
      endedAt: null,
      totalDurationMs: null,
    });
    const noCreated = deriveJobTimes({ ...REAL, jobCreatedAt: undefined });
    expect(noCreated.completedAt).not.toBeNull();
    expect(noCreated.totalDurationMs).toBeNull();
  });

  it("an inconsistent pair (finished before created) yields no duration instead of a negative one", () => {
    const t = deriveJobTimes({ ...REAL, jobCreatedAt: "2026-12-14T22:00:00.000Z" });
    expect(t.totalDurationMs).toBeNull();
  });

  it("durations are readable", () => {
    expect(formatDurationMs(45_400)).toBe("45 s");
    expect(formatDurationMs(120_000)).toBe("2 min");
    expect(formatDurationMs(3_900_000)).toBe("1 h 05 min");
    expect(formatDurationMs(null)).toBeNull();
    expect(formatDurationMs(-1)).toBeNull();
  });

  it("stored in UTC, shown in the reader's time zone", () => {
    const d = new Date(REAL.finishedAt);
    expect(formatLocalDateTime(d, "pt-BR", "America/Sao_Paulo")).toContain("18:39");
    expect(formatLocalDateTime(d, "pt-BR", "UTC")).toContain("21:39");
    expect(formatLocalDateTime(d, "en", "Europe/Lisbon")).toContain("9:39");
  });
});
