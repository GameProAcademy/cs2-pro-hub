import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";

import {
  copyEvidenceBatch,
  encodeKey,
  handoffExport,
  isDemoLike,
  sha256Hex,
  type TransferDb,
} from "@/lib/r2Transfer.server";

const MIGRATION = readFileSync(
  "supabase/migrations/20261215230000_r2_storage_transfer.sql",
  "utf8",
);
const ROUTE = readFileSync("src/routes/api/public/storage-transfer-r2.ts", "utf8");

const sha = (b: Uint8Array<ArrayBuffer>) => createHash("sha256").update(b).digest("hex");
const CFG = { gateway_url: "https://gw.example", tokens: { evidence: "tok-e", backups: "tok-b" } };

function fakeDb(opts: {
  items?: Array<{ id: number; source_bucket: string; source_name: string; dest_key: string }>;
  files?: Record<string, Uint8Array<ArrayBuffer>>;
  finishReturns?: boolean;
}) {
  const finished: Array<Record<string, unknown>> = [];
  const downloads: string[] = [];
  const signed: string[] = [];
  const db: TransferDb = {
    rpc: async (fn, args) => {
      if (fn === "r2_transfer_config_get") return { data: CFG, error: null };
      if (fn === "r2_transfer_claim")
        return {
          data: {
            claim_token: "claim-1",
            items: (opts.items ?? []).map((i) => ({ ...i, dest: "evidence" })),
          },
          error: null,
        };
      if (fn === "r2_transfer_finish") {
        finished.push(args ?? {});
        return { data: opts.finishReturns ?? true, error: null };
      }
      return { data: null, error: { message: "unknown rpc" } };
    },
    storage: {
      from: (bucket: string) => ({
        download: async (path: string) => {
          downloads.push(`${bucket}/${path}`);
          const f = opts.files?.[`${bucket}/${path}`];
          return f
            ? { data: new Blob([f]), error: null }
            : { data: null, error: { message: "404" } };
        },
        createSignedUrl: async (path: string) => {
          signed.push(`${bucket}/${path}`);
          return {
            data: { signedUrl: `https://storage.example/sign/${path}?token=secret` },
            error: null,
          };
        },
        list: async (_p: string, o: { search: string }) => ({
          data: opts.files?.[`${bucket}/${o.search}`]
            ? [
                {
                  name: o.search,
                  metadata: { size: opts.files[`${bucket}/${o.search}`]!.byteLength },
                },
              ]
            : [],
          error: null,
        }),
      }),
    },
  };
  return { db, finished, downloads, signed };
}

function fakeGateway(mode: "verify" | "wrong-sha" | "500" = "verify") {
  const puts: Array<{ url: string; sha: string; auth: string; body: Uint8Array<ArrayBuffer> }> = [];
  const fetchImpl = async (url: string, init: RequestInit) => {
    const body = init.body as Uint8Array<ArrayBuffer>;
    const headers = init.headers as Record<string, string>;
    puts.push({ url, sha: headers["x-sha256"]!, auth: headers["authorization"]!, body });
    if (mode === "500") return new Response("{}", { status: 500 });
    const real = sha(body);
    return Response.json(
      {
        sha256: mode === "wrong-sha" ? "0".repeat(64) : real,
        verified: real === headers["x-sha256"],
      },
      { status: 201 },
    );
  };
  return { fetchImpl, puts };
}

describe("r2 transfer — invariants", () => {
  it("A: demo files are recognised by bucket and extension", () => {
    expect(isDemoLike("demos", "a/b.bin")).toBe(true);
    expect(isDemoLike("r5-forensic-staging", "x")).toBe(true);
    expect(isDemoLike("cs2-raw-evidence", "u/x.DEM")).toBe(true);
    expect(isDemoLike("cs2-raw-evidence", "u/raw.json.gz")).toBe(false);
  });

  it("B: keys are segment-encoded and traversal is refused", () => {
    expect(encodeKey("cs2-raw-evidence/u 1/a#b.json")).toBe("cs2-raw-evidence/u%201/a%23b.json");
    expect(() => encodeKey("a/../b")).toThrow("BAD_KEY");
    expect(() => encodeKey("/abs")).toThrow("BAD_KEY");
  });

  it("C: sha256Hex matches node crypto", async () => {
    const b = new TextEncoder().encode("gamepro");
    expect(await sha256Hex(b)).toBe(sha(b));
  });

  it("D: copies a batch with the gateway-verified SHA-256 and finishes each item as done", async () => {
    const a = new TextEncoder().encode("raw-a");
    const b = new TextEncoder().encode("raw-b");
    const { db, finished } = fakeDb({
      items: [
        {
          id: 1,
          source_bucket: "cs2-raw-evidence",
          source_name: "u/a.json",
          dest_key: "cs2-raw-evidence/u/a.json",
        },
        {
          id: 2,
          source_bucket: "cs2-raw-evidence",
          source_name: "u/b.json",
          dest_key: "cs2-raw-evidence/u/b.json",
        },
      ],
      files: { "cs2-raw-evidence/u/a.json": a, "cs2-raw-evidence/u/b.json": b },
    });
    const gw = fakeGateway();
    const s = await copyEvidenceBatch(db, gw.fetchImpl);
    expect(s).toEqual({ claimed: 2, done: 2, failed: 0, refusedDemo: 0 });
    expect(gw.puts.map((p) => p.url)).toEqual([
      "https://gw.example/v1/evidence/cs2-raw-evidence/u/a.json",
      "https://gw.example/v1/evidence/cs2-raw-evidence/u/b.json",
    ]);
    expect(gw.puts.every((p) => p.auth === "Bearer tok-e")).toBe(true);
    expect(finished).toEqual([
      expect.objectContaining({ _id: 1, _ok: true, _sha256: sha(a), _source_bytes: a.byteLength }),
      expect.objectContaining({ _id: 2, _ok: true, _sha256: sha(b), _source_bytes: b.byteLength }),
    ]);
  });

  it("E: a demo item is refused before any download or upload", async () => {
    const { db, finished, downloads } = fakeDb({
      items: [{ id: 3, source_bucket: "demos", source_name: "u/x.dem", dest_key: "x.dem" }],
      files: { "demos/u/x.dem": new Uint8Array([1]) },
    });
    const gw = fakeGateway();
    const s = await copyEvidenceBatch(db, gw.fetchImpl);
    expect(s.refusedDemo).toBe(1);
    expect(downloads).toEqual([]);
    expect(gw.puts).toEqual([]);
    expect(finished[0]).toMatchObject({ _ok: false, _error: "DEMO_REFUSED" });
  });

  it("F: gateway failures and unverified hashes never mark an item done", async () => {
    const f = new TextEncoder().encode("x");
    const items = [
      {
        id: 4,
        source_bucket: "cs2-raw-evidence",
        source_name: "x",
        dest_key: "cs2-raw-evidence/x",
      },
    ];
    for (const [mode, code] of [
      ["500", "GATEWAY_500"],
      ["wrong-sha", "GATEWAY_UNVERIFIED"],
    ] as const) {
      const { db, finished } = fakeDb({ items, files: { "cs2-raw-evidence/x": f } });
      const s = await copyEvidenceBatch(db, fakeGateway(mode).fetchImpl);
      expect(s.done).toBe(0);
      expect(finished[0]).toMatchObject({ _ok: false, _error: code, _sha256: null });
    }
  });

  it("G: a missing source object fails with DOWNLOAD_FAILED and no upload", async () => {
    const { db, finished } = fakeDb({
      items: [
        {
          id: 5,
          source_bucket: "cs2-raw-evidence",
          source_name: "gone",
          dest_key: "cs2-raw-evidence/gone",
        },
      ],
    });
    const gw = fakeGateway();
    await copyEvidenceBatch(db, gw.fetchImpl);
    expect(gw.puts).toEqual([]);
    expect(finished[0]).toMatchObject({ _ok: false, _error: "DOWNLOAD_FAILED" });
  });

  it("H: export hand-off only for database_export_* and never returns the signed URL", async () => {
    const exp = new Uint8Array(1234);
    const { db, signed } = fakeDb({ files: { "database_export_15_12_26/g.backup": exp } });
    const gw = fakeGateway();
    const r = await handoffExport(
      db,
      gw.fetchImpl,
      "database_export_15_12_26",
      "g.backup",
      new Date("2026-12-15T22:00:00Z"),
    );
    expect(r).toEqual({ key: "migration/handoff/20261215T220000Z.json", sourceBytes: 1234 });
    expect(JSON.stringify(r)).not.toContain("token=");
    expect(signed).toEqual(["database_export_15_12_26/g.backup"]);
    const doc = JSON.parse(new TextDecoder().decode(gw.puts[0]!.body));
    expect(doc).toMatchObject({
      format: "gamepro-export-handoff/v1",
      source_bytes: 1234,
      expires_at: "2026-12-15T22:15:00.000Z",
    });
    expect(gw.puts[0]!.auth).toBe("Bearer tok-b");
    await expect(handoffExport(db, gw.fetchImpl, "demos", "g.backup")).rejects.toThrow(
      "EXPORT_BUCKET_REFUSED",
    );
    await expect(
      handoffExport(db, gw.fetchImpl, "database_export_15_12_26", "../x"),
    ).rejects.toThrow("EXPORT_NAME_REFUSED");
    await expect(
      handoffExport(db, gw.fetchImpl, "database_export_15_12_26", "x.dem"),
    ).rejects.toThrow("EXPORT_NAME_REFUSED");
  });
});

describe("r2 transfer — migration and route", () => {
  it("I: migration is transactional, service-role only, and blocks demos in the queue", () => {
    expect(MIGRATION.trimStart().startsWith("--")).toBe(true);
    expect(MIGRATION).toContain("BEGIN;");
    expect(MIGRATION.trimEnd().endsWith("COMMIT;")).toBe(true);
    expect(MIGRATION).toContain("r2_transfer_queue_no_demos");
    expect(MIGRATION).toMatch(/source_bucket NOT IN \('demos','r5-forensic-staging'\)/);
    for (const fn of ["r2_transfer_config_get()", "r2_transfer_claim(integer, integer)"]) {
      expect(MIGRATION).toContain(
        `REVOKE ALL ON FUNCTION public.${fn} FROM PUBLIC, anon, authenticated;`,
      );
      expect(MIGRATION).toContain(`GRANT EXECUTE ON FUNCTION public.${fn} TO service_role;`);
    }
    expect(MIGRATION.match(/SET search_path = ''/g)?.length).toBe(3);
    expect(MIGRATION).toContain("FOR UPDATE SKIP LOCKED");
    expect(MIGRATION).not.toMatch(/\bDELETE\b|\bTRUNCATE\b|storage\.objects/i);
  });

  it("J: route requires the scheduler secret and returns no URL", () => {
    expect(ROUTE).toContain("authenticatePipelineCronRequest(request)");
    expect(ROUTE.indexOf("authenticatePipelineCronRequest(request)")).toBeLessThan(
      ROUTE.indexOf("request.json()"),
    );
    expect(ROUTE).not.toMatch(/signedUrl|signed_url/);
    expect(ROUTE).not.toMatch(/\.remove\(|\.delete\(/);
  });
});
