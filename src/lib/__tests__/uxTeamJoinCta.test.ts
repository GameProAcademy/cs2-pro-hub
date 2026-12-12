/** UX 1.1 — public team page: join / contact call to action for visitors without an account. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const cta = readFileSync("src/components/team/TeamJoinCta.tsx", "utf8");
const view = readFileSync("src/components/team/PublicTeamView.tsx", "utf8");

describe("TeamJoinCta", () => {
  it("only for visitors without a session; next to the recruiting badge", () => {
    expect(cta).toContain("if (signedIn) return null;");
    expect(view).toMatch(
      /data-public-recruiting=\{team\.recruiting\}[\s\S]{0,600}<TeamJoinCta team=\{team\} \/>/,
    );
  });
  it("recruiting → join, otherwise → contact; both open the dialog", () => {
    expect(cta).toContain('const mode: Mode = team.recruiting ? "join" : "contact";');
    expect(cta).toContain('t(mode === "join" ? "team.cta.join" : "team.cta.contact")');
    expect(cta).toContain("<Dialog open={open} onOpenChange={setOpen}>");
  });
  it("explains the steps and links to sign-up and login; sends nothing", () => {
    expect(cta).toContain('to="/register"');
    expect(cta).toContain('to="/login"');
    expect(cta).not.toMatch(/useMutation|createServerFn|fetch\(/);
  });
});
