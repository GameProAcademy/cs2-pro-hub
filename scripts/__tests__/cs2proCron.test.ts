import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const prod = readFileSync(resolve("ops/cs2pro-cron/production.sql"), "utf8");
const stg = readFileSync(resolve("ops/cs2pro-cron/staging.sql"), "utf8");

/** Lovable cron.job, 17/12/2026 04:50 UTC. */
const LOVABLE: Array<[string, string]> = [
  ["cs2-demo-pipeline", "* * * * *"],
  ["notification-retention", "17 3 * * *"],
  ["notification-campaigns", "* * * * *"],
  ["team-retention", "23 * * * *"],
  ["team-retention-media", "29 * * * *"],
  ["account-network-retention", "41 3 * * *"],
  ["account-lifecycle", "17 * * * *"],
  ["marketing-sync", "*/10 * * * *"],
  ["marketing-sync-retention", "53 4 * * *"],
  ["team-change-dispatch", "* * * * *"],
  ["security-events-retention", "53 3 * * *"],
];

describe("W7 — scheduled tasks for cs2pro", () => {
  it("production recreates exactly the 11 Lovable tasks with the same schedules", () => {
    const scheduled = [...prod.matchAll(/cron\.schedule\('([^']+)', '([^']+)'/g)].map((m) => [
      m[1],
      m[2],
    ]);
    expect(scheduled).toEqual(LOVABLE);
  });

  it("production refuses to run while staging artefacts exist and only targets gamepro.network", () => {
    expect(prod).toContain("private.staging_gate_scheduler");
    expect(prod).toContain("cs2-demo-pipeline-staging");
    expect(prod).not.toContain("workers.dev");
    expect(prod).not.toContain("x-staging-access");
    for (const url of prod.match(/https:\/\/[^'/]+/g) ?? [])
      expect(url).toBe("https://gamepro.network");
  });

  it("staging never schedules tasks that reach real people or external lists", () => {
    for (const forbidden of ["account-lifecycle", "marketing-sync'", "notification-campaigns"]) {
      expect(stg).not.toMatch(new RegExp(`cron\\.schedule\\('${forbidden}`));
    }
    expect(stg).not.toContain("gamepro.network");
    expect(stg).toContain("STAGING_GUARD");
  });

  it("neither script embeds a secret value", () => {
    for (const sql of [prod, stg]) {
      expect(sql).not.toMatch(/Bearer [A-Za-z0-9+/=_-]{16,}/);
      expect(sql).toContain("(select token from private.pipeline_scheduler_secret where id");
    }
  });
});
