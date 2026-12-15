/** P5/P8 service guards and Worker lifecycle (fake Worker; the real run is the lab/E2E). */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/client-parser/largeDemHash", () => ({
  hashLargeDemInWorker: vi.fn(async () => ({ sha256: "a".repeat(64), bytesRead: 8 })),
}));
vi.mock("../browserOfficial.sources", () => ({
  OFFICIAL_SOURCES: { modules: {}, shim: "", runner: "" },
}));

import { runBrowserOfficialParse } from "../browserOfficial.service";
import { BROWSER_OFFICIAL_RUNNER_SCHEMA } from "../browserOfficial.constants";

const LAB = { VITE_BROWSER_OFFICIAL_PARSER: "lab" };
const demo = (bytes = "PBDEMS2\0rest") => new File([bytes], "x.dem");

class FakeWorker {
  static instances: FakeWorker[] = [];
  static behaviour: (w: FakeWorker, request: { runId: string }) => void = () => {};
  onmessage: ((e: MessageEvent) => void) | null = null;
  onerror: (() => void) | null = null;
  onmessageerror: (() => void) | null = null;
  terminated = false;
  constructor() {
    FakeWorker.instances.push(this);
  }
  postMessage(request: { runId: string }) {
    FakeWorker.behaviour(this, request);
  }
  emit(data: unknown) {
    this.onmessage?.({ data } as MessageEvent);
  }
  terminate() {
    this.terminated = true;
  }
}

beforeEach(() => {
  FakeWorker.instances = [];
  vi.stubGlobal("Worker", FakeWorker);
});
afterEach(() => vi.unstubAllGlobals());

describe("BrowserOfficialParserService", () => {
  it("refuses when the flag is off and in production builds, before reading the demo", async () => {
    await expect(runBrowserOfficialParse(demo(), { env: {} })).rejects.toMatchObject({
      code: "CLIENT_PARSER_UNAVAILABLE",
    });
    await expect(
      runBrowserOfficialParse(demo(), { env: { PROD: true, ...LAB } }),
    ).rejects.toMatchObject({
      code: "CLIENT_PARSER_UNAVAILABLE",
    });
    expect(FakeWorker.instances).toHaveLength(0);
  });

  it("keeps the 128 MiB limit and the CS2 magic check", async () => {
    const big = new File(["PBDEMS2\0"], "big.dem");
    Object.defineProperty(big, "size", { value: 128 * 1024 * 1024 + 1 });
    await expect(runBrowserOfficialParse(big, { env: LAB })).rejects.toMatchObject({
      code: "CLIENT_DEMO_TOO_LARGE",
    });
    await expect(
      runBrowserOfficialParse(demo("HL2DEMO\0csgo"), { env: LAB }),
    ).rejects.toMatchObject({ code: "CLIENT_DEMO_INVALID" });
    await expect(
      runBrowserOfficialParse(new File([], "e.dem"), { env: LAB }),
    ).rejects.toMatchObject({ code: "CLIENT_DEMO_INVALID" });
    expect(FakeWorker.instances).toHaveLength(0);
  });

  it("maps a Worker stage error and always terminates the Worker", async () => {
    FakeWorker.behaviour = (w, r) =>
      w.emit({ type: "ERROR", runId: r.runId, stage: "ASSETS", kind: "AssetIntegrityMismatch" });
    await expect(runBrowserOfficialParse(demo(), { env: LAB })).rejects.toMatchObject({
      code: "CLIENT_WASM_INTEGRITY_MISMATCH",
    });
    expect(FakeWorker.instances[0]!.terminated).toBe(true);
  });

  it("ignores stale or foreign messages and times out", async () => {
    FakeWorker.behaviour = (w) =>
      w.emit({ type: "RESULT", runId: "someone-else", json: "{}", calls: [], timings: {} });
    await expect(
      runBrowserOfficialParse(demo(), { env: LAB, timeoutMs: 20 }),
    ).rejects.toMatchObject({ code: "CLIENT_PARSE_TIMEOUT" });
    expect(FakeWorker.instances[0]!.terminated).toBe(true);
  });

  it("cancels on abort and releases the slot for the next run", async () => {
    const controller = new AbortController();
    FakeWorker.behaviour = () => setTimeout(() => controller.abort(), 5);
    await expect(
      runBrowserOfficialParse(demo(), { env: LAB, signal: controller.signal }),
    ).rejects.toMatchObject({
      code: "CLIENT_CANCELLED",
    });
    expect(FakeWorker.instances[0]!.terminated).toBe(true);
    FakeWorker.behaviour = (w, r) =>
      w.emit({
        type: "RESULT",
        runId: r.runId,
        json: JSON.stringify({
          schema: BROWSER_OFFICIAL_RUNNER_SCHEMA,
          ok: false,
          error_type: "CorruptedDemoError",
        }),
        calls: [],
        timings: {},
      });
    await expect(runBrowserOfficialParse(demo(), { env: LAB })).rejects.toMatchObject({
      code: "CLIENT_DEMO_CORRUPTED",
    });
  });

  it("refuses a production build even when the caller injects a lab env", async () => {
    vi.stubEnv("PROD", true);
    try {
      await expect(runBrowserOfficialParse(demo(), { env: LAB })).rejects.toMatchObject({
        code: "CLIENT_PARSER_UNAVAILABLE",
      });
    } finally {
      vi.unstubAllEnvs();
    }
    expect(FakeWorker.instances).toHaveLength(0);
  });

  it("honours an abort that arrives after hashing and before the Worker starts", async () => {
    const { hashLargeDemInWorker } = await import("@/lib/client-parser/largeDemHash");
    const controller = new AbortController();
    vi.mocked(hashLargeDemInWorker).mockImplementationOnce(async () => {
      controller.abort();
      return { sha256: "a".repeat(64), bytesRead: 8 };
    });
    await expect(
      runBrowserOfficialParse(demo(), { env: LAB, signal: controller.signal }),
    ).rejects.toMatchObject({ code: "CLIENT_CANCELLED" });
    expect(FakeWorker.instances).toHaveLength(0);
  });

  it("removes its abort listener when the run times out", async () => {
    const controller = new AbortController();
    const remove = vi.spyOn(controller.signal, "removeEventListener");
    FakeWorker.behaviour = () => {};
    await expect(
      runBrowserOfficialParse(demo(), { env: LAB, signal: controller.signal, timeoutMs: 10 }),
    ).rejects.toMatchObject({ code: "CLIENT_PARSE_TIMEOUT" });
    expect(remove).toHaveBeenCalledWith("abort", expect.any(Function));
  });

  it("refuses a second concurrent run on the same page", async () => {
    FakeWorker.behaviour = () => {};
    const first = runBrowserOfficialParse(demo(), { env: LAB, timeoutMs: 50 });
    await expect(runBrowserOfficialParse(demo(), { env: LAB })).rejects.toMatchObject({
      code: "CLIENT_PARSER_BUSY",
    });
    await expect(first).rejects.toMatchObject({ code: "CLIENT_PARSE_TIMEOUT" });
  });
});
