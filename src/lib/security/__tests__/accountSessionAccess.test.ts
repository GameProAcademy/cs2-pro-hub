/**
 * Security Hardening 1.0 — old sessions of deactivated / revoked accounts.
 * The SQL behaviour is tested with pgTAP (scripts/security/sql-harness/10_account_lifecycle.test.sql);
 * here: the server middleware fails closed, and no server function can skip it by accident.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
vi.mock("@tanstack/react-start", () => ({
  createMiddleware: () => ({ middleware: () => ({ server: (fn: unknown) => fn }) }),
}));

const {
  assertActiveAccount,
  ACTIVE_ACCOUNT_EXEMPT,
  UPLOAD_ACCESS_MODULES,
  ACCOUNT_INACTIVE_ERROR,
} = await import("@/lib/security/requireActiveAccount");

const ROOT = process.cwd();
const MIGRATION = readFileSync(
  join(ROOT, "supabase/migrations/20261210120000_security_account_session_access.sql"),
  "utf8",
);
const client = (data: unknown, error: unknown = null) => ({
  rpc: vi.fn(async () => ({ data, error })),
});

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (name !== "__tests__" && name !== "node_modules") walk(p, out);
    } else if (/\.(ts|tsx)$/.test(name)) out.push(p);
  }
  return out;
}

describe("requireActiveAccount — fails closed", () => {
  it("passes only for a confirmed 'full' account", async () => {
    await expect(assertActiveAccount(client("full"))).resolves.toBeUndefined();
  });

  it.each([
    ["reactivation session", client("reactivation")],
    ["revoked / deactivated", client("none")],
    ["RPC error (PostgREST refused the session)", client(null, { code: "42501" })],
    ["unexpected value", client(true)],
  ])("refuses: %s", async (_label, c) => {
    await expect(assertActiveAccount(c)).rejects.toThrow(ACCOUNT_INACTIVE_ERROR);
  });

  it("refuses when the client throws", async () => {
    const c = {
      rpc: vi.fn(async () => {
        throw new Error("network");
      }),
    };
    await expect(assertActiveAccount(c)).rejects.toThrow(ACCOUNT_INACTIVE_ERROR);
  });
});

describe("every authenticated server function checks the account", () => {
  const files = walk(join(ROOT, "src")).map((f) => relative(ROOT, f).replace(/\\/g, "/"));

  it("only the documented exceptions keep plain requireSupabaseAuth", () => {
    const plain = files.filter(
      (f) =>
        f !== "src/lib/security/requireActiveAccount.ts" &&
        readFileSync(join(ROOT, f), "utf8").includes("middleware([requireSupabaseAuth])"),
    );
    expect(plain.sort()).toEqual([...ACTIVE_ACCOUNT_EXEMPT].sort());
  });

  it("the exceptions are exactly the sign-in / reactivation / second-step modules", () => {
    for (const f of ACTIVE_ACCOUNT_EXEMPT) expect(files).toContain(f);
    expect(ACTIVE_ACCOUNT_EXEMPT).toHaveLength(2);
  });

  it("the upload pipeline requires a live 'full' or 'reactivation' session (Phase 6)", () => {
    const using = files.filter((f) =>
      readFileSync(join(ROOT, f), "utf8").includes("middleware([requireUploadAccess])"),
    );
    expect(using.sort()).toEqual([...UPLOAD_ACCESS_MODULES].sort());
  });

  it("the active-account middleware is used widely (no silent regression)", () => {
    const n = files
      .map(
        (f) =>
          readFileSync(join(ROOT, f), "utf8").split("middleware([requireActiveAccount])").length -
          1,
      )
      .reduce((a, b) => a + b, 0);
    expect(n).toBeGreaterThanOrEqual(250);
  });
});

describe("migration 20261210120000 — shape", () => {
  it("checks the session in auth.sessions and the profile status, for the caller only", () => {
    expect(MIGRATION).toContain("CREATE OR REPLACE FUNCTION public.caller_account_access()");
    expect(MIGRATION).toMatch(
      /FROM auth\.sessions s\s+WHERE s\.id = me\.sid AND s\.user_id = me\.uid/,
    );
    expect(MIGRATION).toContain(
      "REVOKE ALL ON FUNCTION public.caller_account_access() FROM PUBLIC, anon;",
    );
  });

  it("uses RESTRICTIVE policies (AND-ed, never bypassed by a permissive one)", () => {
    expect(MIGRATION).toContain("AS RESTRICTIVE FOR ALL TO authenticated");
    expect(MIGRATION).toContain("ON storage.objects AS RESTRICTIVE FOR ALL TO authenticated");
    expect(MIGRATION).not.toMatch(/USING \(true\)|WITH CHECK \(true\)/i);
  });

  it("revokes sessions on deactivation and checks every REST request", () => {
    expect(MIGRATION).toContain("PERFORM public.revoke_account_sessions(NEW.id);");
    expect(MIGRATION).toContain(
      "REVOKE ALL ON FUNCTION public.revoke_account_sessions(uuid) FROM PUBLIC, anon, authenticated;",
    );
    expect(MIGRATION).toContain("pgrst.db_pre_request = ''public.pgrst_check_request''");
  });

  it("the reactivation session keeps only the upload / identification tables", () => {
    const block = MIGRATION.slice(MIGRATION.indexOf("reactivation_ok text[]"));
    const list = block.slice(0, block.indexOf("];"));
    for (const t of ["uploads", "demo_jobs", "match_participants", "player_profiles", "profiles"])
      expect(list).toContain(`'${t}'`);
    for (const t of ["training_plans", "analyses", "coach_messages"])
      expect(list).not.toContain(`'${t}'`);
  });
});
