import { syntheticDemo } from "@/test-fixtures/syntheticDemo";
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";

import { bunzip2 } from "@/lib/steam/autoimport/bunzip2";

import { detectContainer, prepareDemoBytes } from "../demoFile";

const fx = JSON.parse(
  readFileSync(
    new URL("../../steam/autoimport/__tests__/fixtures/bz2-vectors.json", import.meta.url),
    "utf8",
  ),
) as Record<string, { bz2: string; len: number }>;
const DEMO = syntheticDemo(); // SIMULATED
const bunzip = (b: Uint8Array) => bunzip2(b, { maxOutputBytes: 1_500 * 1024 * 1024 });

describe("prepareDemoBytes (shared by every adapter)", () => {
  it("passes a plain CS2 demo through unchanged (Gamers Club)", async () => {
    const out = await prepareDemoBytes(DEMO, { bunzip });
    expect(out.container).toBe("dem");
    expect(out.chunks).toEqual([DEMO]);
  });

  it("decompresses bzip2 (Steam) and gzip, by content not by name", async () => {
    // SIMULATED synthetic demo in Valve's bzip2 container (the old bz2 vectors are not CS2-shaped).
    const sim = JSON.parse(
      readFileSync(
        new URL("../../../test-fixtures/simulated-containers.json", import.meta.url),
        "utf8",
      ),
    ) as { size: number; positive: Record<string, string> };
    const bz = await prepareDemoBytes(
      Uint8Array.from(Buffer.from(sim.positive["steam_bz2"]!, "base64")),
      {
        bunzip,
      },
    );
    expect(bz.container).toBe("bzip2");
    expect(bz.chunks.reduce((n, c) => n + c.length, 0)).toBe(sim.size);
    const gz = await prepareDemoBytes(new Uint8Array(gzipSync(Buffer.from(DEMO))), { bunzip });
    expect(gz.container).toBe("gzip");
    expect(Buffer.concat(gz.chunks.map((c) => Buffer.from(c)))).toEqual(Buffer.from(DEMO));
  });

  it("refuses empty files, non-demos, demos hidden in a non-demo archive and zip", async () => {
    await expect(prepareDemoBytes(new Uint8Array(), { bunzip })).rejects.toMatchObject({
      code: "EMPTY_FILE",
    });
    await expect(
      prepareDemoBytes(new TextEncoder().encode("<html>404</html>"), { bunzip }),
    ).rejects.toMatchObject({ code: "NOT_A_CS2_DEMO" });
    await expect(
      prepareDemoBytes(new Uint8Array(gzipSync(Buffer.from("not a demo"))), { bunzip }),
    ).rejects.toMatchObject({ code: "NOT_A_CS2_DEMO" });
    await expect(
      prepareDemoBytes(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0]), { bunzip }),
    ).rejects.toMatchObject({ code: "UNSUPPORTED_ARCHIVE" });
  });

  it("enforces the size cap on every container", async () => {
    await expect(prepareDemoBytes(DEMO, { bunzip, maxOutputBytes: 4 })).rejects.toMatchObject({
      code: "OUTPUT_TOO_LARGE",
    });
    const big = new Uint8Array(gzipSync(Buffer.concat([Buffer.from(DEMO), Buffer.alloc(100_000)])));
    await expect(prepareDemoBytes(big, { bunzip, maxOutputBytes: 1_000 })).rejects.toMatchObject({
      code: "OUTPUT_TOO_LARGE",
    });
  });

  it("detects containers from magic bytes", () => {
    expect(detectContainer(DEMO)).toBe("dem");
    expect(detectContainer(new Uint8Array([0x42, 0x5a, 0x68, 0x39]))).toBe("bzip2");
    expect(detectContainer(new Uint8Array([0x1f, 0x8b]))).toBe("gzip");
    expect(detectContainer(new Uint8Array([1, 2, 3]))).toBe("unknown");
  });
});
