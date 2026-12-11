/** Security Program Phase 6 — upload pipeline protections (SQL: pgTAP 90_upload_quota). */
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    const chain = {
      middleware: () => chain,
      inputValidator: () => chain,
      handler: (f: unknown) => f,
    };
    return chain;
  },
  createMiddleware: () => ({ middleware: () => ({ server: (fn: unknown) => fn }) }),
}));

const { safeDemoFileName, uploadQuotaError } = await import("@/lib/pipeline.functions");
const { hasCs2DemoMagic, CS2_DEMO_MAGIC } = await import("@/lib/pipeline/storage.server");
const { assertUploadAccess, ACCOUNT_INACTIVE_ERROR, MFA_REQUIRED_ERROR } =
  await import("@/lib/security/requireActiveAccount");

const read = (p: string) => readFileSync(p, "utf8");
const client = (data: unknown) => ({ rpc: vi.fn(async () => ({ data, error: null })) });

describe("file names", () => {
  it("keep only a clean base name ending in .dem", () => {
    expect(safeDemoFileName("match.dem")).toBe("match.dem");
    expect(safeDemoFileName("../../etc/passwd.dem")).toBe("passwd.dem");
    expect(safeDemoFileName("C:\\\\x\\\\y\\\\final.DEM")).toBe("final.DEM");
    expect(safeDemoFileName("evil\u202Emed.dem")).toBe("evilmed.dem");
    expect(safeDemoFileName("a\u0000b.dem")).toBe("ab.dem");
    expect(safeDemoFileName("notademo.exe")).toBeNull();
    expect(safeDemoFileName("/.dem")).toBeNull();
    expect(safeDemoFileName(`${"x".repeat(300)}.dem`)?.length).toBe(120);
  });
});

describe("binary check", () => {
  it("recognises the CS2 header and refuses anything else (empty included)", () => {
    expect(hasCs2DemoMagic(CS2_DEMO_MAGIC)).toBe(true);
    expect(hasCs2DemoMagic(new TextEncoder().encode("HL2DEMO\0"))).toBe(false);
    expect(hasCs2DemoMagic(new Uint8Array([0x50, 0x4b, 3, 4, 0, 0, 0, 0]))).toBe(false);
    expect(hasCs2DemoMagic(new Uint8Array())).toBe(false);
    expect(hasCs2DemoMagic(null)).toBeNull();
  });
  it("is checked with a ranged read before queueing, together with the declared size", () => {
    const fn = read("src/lib/pipeline.functions.ts");
    expect(fn).toMatch(
      /stored\.size !== Number\(upload\.file_size\)[\s\S]{0,120}FILE_SIZE_MISMATCH/,
    );
    expect(fn).toMatch(/hasCs2DemoMagic\(await readDemoHeader\(upload\.storage_path\)\) === false/);
    const st = read("src/lib/pipeline/storage.server.ts");
    expect(st).toContain('headers: { Range: "bytes=0-7" }');
    expect(st).toContain("createSignedUrl(storagePath, 60)");
  });
});

describe("G1 — reservation limits", () => {
  it("maps the database refusal with its wait time", () => {
    expect(uploadQuotaError({ message: "UPLOAD_RATE_LIMITED", hint: "retry_after=1200" })).toEqual({
      code: "UPLOAD_RATE_LIMITED",
      retryAfter: 1200,
    });
    expect(uploadQuotaError({ message: "UPLOAD_CONCURRENCY_LIMIT" })).toEqual({
      code: "UPLOAD_CONCURRENCY_LIMIT",
      retryAfter: 300,
    });
    expect(uploadQuotaError({ message: "other" })).toBeNull();
  });
  it("is a trigger on every upload insert, serialised per player", () => {
    const m = read("supabase/migrations/20261211150000_security_upload_quota.sql");
    expect(m).toContain("CREATE TRIGGER uploads_quota BEFORE INSERT ON public.uploads");
    expect(m).toContain("pg_advisory_xact_lock(hashtextextended('upload_quota:'");
    expect(m).toContain("_hour >= 20 OR _day >= 60");
    expect(m).toContain("_open >= 5");
  });
});

describe("pipeline session gate", () => {
  it.each([
    ["full", true],
    ["reactivation", true],
  ])("allows %s", async (access) => {
    await expect(assertUploadAccess(client(access))).resolves.toBeUndefined();
  });
  it("refuses revoked / pending-second-step / errors", async () => {
    await expect(assertUploadAccess(client("none"))).rejects.toThrow(ACCOUNT_INACTIVE_ERROR);
    await expect(assertUploadAccess(client("mfa_required"))).rejects.toThrow(MFA_REQUIRED_ERROR);
    await expect(assertUploadAccess(client(null))).rejects.toThrow(ACCOUNT_INACTIVE_ERROR);
  });
  it("hybrid browser parser results are never persisted or admitted", () => {
    const f = read("src/lib/client-parser/clientParser.functions.ts");
    expect(f).toContain("persisted: false as const");
    expect(f).toContain('canonicalAdmission: "BLOCKED" as const');
  });
});
