/**
 * The 30-day inactivity lifecycle is OFF (owner decision, 2026-12-10). The hourly job must not
 * warn or deactivate anyone while the switch is off, and it must keep running the pending
 * permanent-deletion jobs.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { INACTIVITY_LIFECYCLE_ENABLED } from "@/lib/account/inactivityPolicy";

const cron = readFileSync(
  join(process.cwd(), "src/routes/api/public/account-lifecycle-cron.ts"),
  "utf8",
);

describe("inactivity lifecycle switch", () => {
  it("is off", () => {
    expect(INACTIVITY_LIFECYCLE_ENABLED).toBe(false);
  });

  it("the warning and the deactivation run only inside the switch", () => {
    const gate = cron.indexOf("if (INACTIVITY_LIFECYCLE_ENABLED) {");
    expect(gate).toBeGreaterThan(-1);
    const deletion = cron.indexOf('.from("account_deletion_jobs")');
    for (const call of [
      '"account_inactivity_candidates"',
      '"account_mark_warned"',
      '"account_deactivate_inactive"',
    ]) {
      const positions = [...cron.matchAll(new RegExp(call, "g"))].map((m) => m.index ?? -1);
      expect(positions.length).toBeGreaterThan(0);
      for (const at of positions) {
        expect(at).toBeGreaterThan(gate);
        expect(at).toBeLessThan(deletion);
      }
    }
  });

  it("permanent-deletion jobs still run outside the switch", () => {
    const tail = cron.slice(cron.indexOf('.from("account_deletion_jobs")'));
    expect(tail).toContain("runAccountDeletionJob(j.id)");
    expect(cron).toContain('inactivity: INACTIVITY_LIFECYCLE_ENABLED ? "on" : "off"');
  });
});
