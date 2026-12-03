import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { postLoginTarget, safeReturnTo } from "@/lib/postLogin";

describe("VGLX post-login landing", () => {
  it("Master Admin lands on the Command Center, players on the dashboard", () => {
    expect(postLoginTarget({ isAdmin: true })).toBe("/admin");
    expect(postLoginTarget({ isAdmin: false })).toBe("/dashboard");
  });

  it("a safe returnTo wins for everyone (admin pages stay gated server-side)", () => {
    expect(postLoginTarget({ isAdmin: true, returnTo: "/matches?page=2" })).toBe("/matches?page=2");
    expect(postLoginTarget({ isAdmin: false, returnTo: "/admin/users" })).toBe("/admin/users");
  });

  it("never returns to an auth page (no loop), another origin or junk", () => {
    for (const bad of [
      "/login",
      "/login?returnTo=/x",
      "/register",
      "/reset-password",
      "/auth/faceit",
      "//evil.example",
      "/\\evil.example",
      "https://evil.example/x",
      "javascript:alert(1)",
      "/",
      "/x\u0000y",
      "",
      42,
      null,
    ]) {
      expect(safeReturnTo(bad), String(bad)).toBeNull();
    }
    expect(postLoginTarget({ isAdmin: false, returnTo: "//evil.example" })).toBe("/dashboard");
  });

  it("the role comes from the server probe, never from the e-mail", () => {
    const src = readFileSync("src/routes/login.tsx", "utf8");
    expect(src).toContain("getAdminSessionProbe");
    expect(src).not.toMatch(/email[^\n]*admin|admin[^\n]*email/i);
    // A failing probe is "not admin", never access.
    expect(src).toMatch(/catch \{\s*isAdmin = false;/);
  });
});
