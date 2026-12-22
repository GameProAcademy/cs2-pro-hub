/**
 * 2026-12-21: /upload on an admin account listed the demos of every account, because the RLS
 * policy `demo_jobs_select_own` lets staff read all rows. The player pages must filter the owner.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const SRC = readFileSync("src/lib/pipeline.functions.ts", "utf8");
const body = (name: string) => {
  const start = SRC.indexOf(`export const ${name} = `);
  expect(start, name).toBeGreaterThan(-1);
  const end = SRC.indexOf("export const ", start + 10);
  return SRC.slice(start, end === -1 ? undefined : end);
};

describe("own demo history", () => {
  it.each(["listMyDemoJobs", "getDemoJobStatus"])("%s reads only the caller's jobs", (name) => {
    expect(body(name)).toMatch(
      /\.from\("demo_jobs"\)\s*\.select\(JOB_COLUMNS\)[^;]*\.eq\("user_id", context\.userId\)/,
    );
  });
});
