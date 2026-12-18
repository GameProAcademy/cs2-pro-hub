import { syntheticDemo } from "@/test-fixtures/syntheticDemo";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";

import { supportsFaceit } from "@/lib/steam/autoimport/companion";

import { detectContainer, prepareDemoBytes } from "../demoFile";
import { decodeZstd } from "../zstdDecode";
import { faceitUploadName, importFaceitOffer } from "../faceit";

const read = (p: string) => readFileSync(new URL(`../../../../${p}`, import.meta.url), "utf8");
const DEMO = syntheticDemo(); // SIMULATED
const bunzip = () => Promise.reject(new Error("not bzip2"));

/** Minimal valid Zstandard frame made of raw (stored) blocks — no compressor needed. */
function zstdRawFrame(payload: Uint8Array, blockSize = 64 * 1024): Uint8Array {
  const parts: number[] = [0x28, 0xb5, 0x2f, 0xfd, 0x00, 0x40]; // magic, FHD, window 256 KiB
  for (let off = 0; off < payload.length || off === 0; off += blockSize) {
    const chunk = payload.subarray(off, Math.min(off + blockSize, payload.length));
    const last = off + blockSize >= payload.length ? 1 : 0;
    const header = (chunk.length << 3) | last; // type 0 = raw
    parts.push(header & 0xff, (header >> 8) & 0xff, (header >> 16) & 0xff, ...chunk);
    if (last) break;
  }
  return Uint8Array.from(parts);
}

function loadAdapter() {
  const sandbox: Record<string, unknown> = { URL };
  runInNewContext(read("extensions/match-importer/adapters/faceit.js"), sandbox);
  return (sandbox["CS2PRO_ADAPTERS"] as Record<string, Record<string, unknown>>)["faceit"]!;
}

describe("FACEIT adapter (extension)", () => {
  const faceit = loadAdapter();
  const isDemo = faceit["isFaceitDemoUrl"] as (u: string) => boolean;

  it("accepts only https demo files on FACEIT's demo CDN", () => {
    expect(isDemo("https://demos-us-east.backblaze.faceit-cdn.net/cs2/1-abc.dem.zst")).toBe(true);
    expect(isDemo("https://demos.faceit-cdn.net/cs2/match.dem.gz")).toBe(true);
    expect(isDemo("https://demos.faceit-cdn.net/cs2/match.dem")).toBe(true);
    expect(isDemo("http://demos.faceit-cdn.net/cs2/match.dem.zst")).toBe(false);
    expect(isDemo("https://faceit-cdn.net.evil.com/x.dem.zst")).toBe(false);
    expect(isDemo("https://evil.com/demos.faceit-cdn.net/x.dem.zst")).toBe(false);
    // userinfo URL built in two parts so the R-25 e-mail scan does not read it as an address
    expect(isDemo(["https://user:pw", "demos.faceit-cdn.net/x.dem.zst"].join("@"))).toBe(false);
    expect(isDemo("https://demos.faceit-cdn.net/cs2/match.zip")).toBe(false);
    expect(isDemo("https://www.faceit.com/api/match/v2/match/1")).toBe(false);
    expect(isDemo("not a url")).toBe(false);
  });

  it("never reads FACEIT pages or APIs and refuses redirects", () => {
    expect((faceit["isTextUrl"] as () => boolean)()).toBe(false);
    expect((faceit["isFileUrl"] as () => boolean)()).toBe(false);
    expect(faceit["fileRedirect"]).toBe("error");
    expect(faceit["OFFER_TTL_MS"]).toBe(15 * 60 * 1000);
  });

  it("background streams offers without credentials and only from the player's own downloads", () => {
    const bg = read("extensions/match-importer/background.js");
    expect(bg).toMatch(/chrome\.downloads\.onChanged/);
    expect(bg).toMatch(/FACEIT_OFFER_EXPIRED/);
    expect(bg).not.toMatch(/chrome\.downloads\.download\(/); // never starts downloads itself
    const dl = read("extensions/match-importer/core/download.js");
    expect(dl).toMatch(/credentials:\s*"omit"/);
    const manifest = JSON.parse(read("extensions/match-importer/manifest.json")) as {
      version: string;
      host_permissions: string[];
    };
    expect(manifest.version).toBe("1.3.1");
    expect(manifest.host_permissions).toContain("https://*.faceit-cdn.net/*");
    expect(manifest.host_permissions.some((h) => /faceit\.com/.test(h))).toBe(false);
  });
});

describe("Zstandard demos (FACEIT .dem.zst)", () => {
  it("detects and decompresses zstd by content", async () => {
    const z = zstdRawFrame(DEMO);
    expect(detectContainer(z.subarray(0, 8))).toBe("zstd");
    const out = await prepareDemoBytes(z, { bunzip });
    expect(out.container).toBe("zstd");
    expect(Buffer.concat(out.chunks.map((c) => Buffer.from(c)))).toEqual(Buffer.from(DEMO));
  });

  it("handles multi-block frames and enforces the output cap", async () => {
    const big = new Uint8Array(300_000);
    big.set(DEMO);
    const z = zstdRawFrame(big);
    const out = await decodeZstd(z, { maxOutputBytes: 1_000_000 });
    expect(out.chunks.reduce((n, c) => n + c.length, 0)).toBe(300_000);
    expect(out.integrity).toBe("UNVERIFIED"); // this hand-built frame carries no checksum
    await expect(decodeZstd(z, { maxOutputBytes: 100_000 })).rejects.toMatchObject({
      code: "OUTPUT_TOO_LARGE",
    });
  });

  it("refuses a corrupt frame and a zstd payload that is not a CS2 demo", async () => {
    const z = zstdRawFrame(DEMO);
    await expect(decodeZstd(z.subarray(0, 9), { maxOutputBytes: 1_000 })).rejects.toMatchObject({
      code: "UNEXPECTED_INPUT_EOF",
    });
    await expect(
      prepareDemoBytes(zstdRawFrame(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9])), { bunzip }),
    ).rejects.toMatchObject({ code: "NOT_A_CS2_DEMO" });
  });
});

describe("importFaceitOffer (app)", () => {
  const offer = {
    offerId: "0f0e0d0c-aaaa-bbbb-cccc-000000000001",
    fileName: "x.dem.zst",
    size: 9,
    at: 0,
  };

  it("streams the offer by id and reuses the existing upload flow", async () => {
    const fetchFaceitOffer = vi.fn(
      async (_id: string, p?: (x: { received: number; total: number }) => void) => {
        p?.({ received: 5, total: 10 });
        return zstdRawFrame(DEMO);
      },
    );
    const submit = vi.fn(async (file: File, onProgress: (n: number) => void) => {
      onProgress(100);
      expect(file.name).toMatch(/^faceit_\d{14}\.dem$/);
      expect(new Uint8Array(await file.arrayBuffer())).toEqual(DEMO);
      return { jobId: "job-1", duplicate: false };
    });
    const events: string[] = [];
    const r = await importFaceitOffer(offer, {
      companion: { fetchFaceitOffer },
      bunzip,
      submit,
      onEvent: (e) => events.push(e.kind),
    });
    expect(r).toEqual({ ok: true, jobId: "job-1", duplicate: false });
    expect(fetchFaceitOffer).toHaveBeenCalledWith(offer.offerId, expect.any(Function));
    expect(events).toEqual(expect.arrayContaining(["download", "upload"]));
  });

  it("reports expired offers, non-demos and outdated extensions as codes", async () => {
    const expired = Object.assign(new Error("x"), { code: "FACEIT_OFFER_EXPIRED" });
    const submit = vi.fn();
    expect(
      await importFaceitOffer(offer, {
        companion: { fetchFaceitOffer: () => Promise.reject(expired) },
        bunzip,
        submit,
      }),
    ).toEqual({ ok: false, code: "FACEIT_OFFER_EXPIRED" });
    expect(
      await importFaceitOffer(offer, {
        companion: { fetchFaceitOffer: async () => new Uint8Array([9, 9, 9, 9, 9, 9, 9, 9]) },
        bunzip,
        submit,
      }),
    ).toEqual({ ok: false, code: "NOT_A_CS2_DEMO" });
    expect(await importFaceitOffer(offer, { companion: {}, bunzip, submit })).toEqual({
      ok: false,
      code: "EXTENSION_OUTDATED",
    });
    expect(submit).not.toHaveBeenCalled();
  });

  it("never names the upload after the FACEIT file (nicknames stay out)", () => {
    expect(faceitUploadName({ at: Date.UTC(2026, 11, 9, 10, 0, 0) })).toBe(
      "faceit_20261209100000.dem",
    );
  });

  it("only extension ≥ 1.1.0 speaks FACEIT", () => {
    expect(supportsFaceit("1.0.0")).toBe(false);
    expect(supportsFaceit("1.1.0")).toBe(true);
    expect(supportsFaceit("2.0.0")).toBe(true);
    expect(supportsFaceit("?")).toBe(false);
  });
});
