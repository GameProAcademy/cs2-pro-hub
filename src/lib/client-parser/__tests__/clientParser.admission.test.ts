/**
 * P2 — admission control: size limit unchanged, estimated memory budget, one heavy parse
 * per origin at a time, release on every path.
 */
import { describe, expect, it } from "vitest";
import {
  acquireClientParseSlot,
  CLIENT_ASSUMED_DEVICE_MEMORY_GIB,
  CLIENT_PARSE_LOCK_NAME,
  CLIENT_PARSE_MEMORY_MODEL,
  clientParseUserMessage,
  estimateClientParsePeakBytes,
  evaluateClientParseAdmission,
} from "../clientParser.admission";
import { CLIENT_DEMO_MAX_BYTES } from "../clientParser.types";
import { readFileSync } from "node:fs";

const MIB = 1024 * 1024;

/** In-memory Web Locks with the `ifAvailable` semantics of the platform. */
function fakeLocks() {
  const held = new Set<string>();
  const requests: string[] = [];
  return {
    held,
    requests,
    request(
      name: string,
      options: { ifAvailable: boolean },
      callback: (lock: unknown) => Promise<void> | void,
    ) {
      requests.push(name);
      if (held.has(name) && options.ifAvailable) return Promise.resolve(callback(null));
      held.add(name);
      return Promise.resolve(callback({ name })).finally(() => held.delete(name));
    },
  };
}

describe("P2 admission control", () => {
  it("keeps the 128 MiB input limit exactly and checks it before any estimate", () => {
    expect(CLIENT_DEMO_MAX_BYTES).toBe(128 * 1024 * 1024);
    const tooLarge = evaluateClientParseAdmission({
      sizeBytes: CLIENT_DEMO_MAX_BYTES + 1,
      deviceMemoryGiB: 64,
    });
    expect(tooLarge).toMatchObject({ admitted: false, code: "CLIENT_DEMO_TOO_LARGE" });
    expect(evaluateClientParseAdmission({ sizeBytes: 0, deviceMemoryGiB: 8 }).code).toBe(
      "CLIENT_DEMO_INVALID",
    );
  });

  it("labels the memory figure as a laboratory estimate, never a measurement", () => {
    const decision = evaluateClientParseAdmission({ sizeBytes: 100 * MIB, deviceMemoryGiB: 8 });
    expect(decision.estimate.basis).toBe("LAB_BENCHMARK_ESTIMATE");
    expect(CLIENT_PARSE_MEMORY_MODEL.basis).toBe("LAB_BENCHMARK_ESTIMATE");
    expect(decision.estimate.peakBytes).toBe(estimateClientParsePeakBytes(100 * MIB));
  });

  it("admits a demo within the limit on a device that reports enough memory", () => {
    const decision = evaluateClientParseAdmission({
      sizeBytes: CLIENT_DEMO_MAX_BYTES,
      deviceMemoryGiB: 8,
    });
    expect(decision).toMatchObject({ admitted: true, code: null });
    expect(decision.estimate.deviceMemory).toBe("REPORTED");
  });

  it("refuses with a reason when the estimate exceeds half of the reported memory", () => {
    const decision = evaluateClientParseAdmission({
      sizeBytes: CLIENT_DEMO_MAX_BYTES,
      deviceMemoryGiB: 0.5,
    });
    expect(decision).toMatchObject({ admitted: false, code: "CLIENT_DEMO_RESOURCE_RISK" });
    expect(decision.estimate.peakBytes).toBeGreaterThan(decision.estimate.budgetBytes);
  });

  it("assumes a small device when the browser reports nothing (conservative)", () => {
    for (const reported of [null, Number.NaN, 0, -1]) {
      const decision = evaluateClientParseAdmission({
        sizeBytes: 10 * MIB,
        deviceMemoryGiB: reported,
      });
      expect(decision.estimate.deviceMemory).toBe("ASSUMED");
      expect(decision.estimate.deviceMemoryGiB).toBe(CLIENT_ASSUMED_DEVICE_MEMORY_GIB);
    }
  });

  it("allows one heavy parse per page and releases the slot idempotently", async () => {
    const locks = fakeLocks();
    const first = acquireClientParseSlot(locks);
    expect(() => acquireClientParseSlot(locks)).toThrow(
      expect.objectContaining({ code: "CLIENT_PARSER_BUSY" }),
    );
    await expect(first.lock).resolves.toBe(true);
    expect(locks.held.has(CLIENT_PARSE_LOCK_NAME)).toBe(true);
    first.release();
    first.release();
    const second = acquireClientParseSlot(locks);
    // The page's previous lock is fully gone before the next one is requested.
    await expect(second.lock).resolves.toBe(true);
    second.release();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(locks.held.size).toBe(0);
  });

  it("reports when another tab holds the origin-wide lock", async () => {
    const locks = fakeLocks();
    locks.held.add(CLIENT_PARSE_LOCK_NAME);
    const slot = acquireClientParseSlot(locks);
    await expect(slot.lock).resolves.toBe(false);
    slot.release();
    locks.held.clear();
    const next = acquireClientParseSlot(locks);
    await expect(next.lock).resolves.toBe(true);
    next.release();
  });

  it("falls back to a page-wide slot without Web Locks", async () => {
    const slot = acquireClientParseSlot(null);
    await expect(slot.lock).resolves.toBe(true);
    expect(() => acquireClientParseSlot(null)).toThrow(
      expect.objectContaining({ code: "CLIENT_PARSER_BUSY" }),
    );
    slot.release();
    acquireClientParseSlot(null).release();
  });

  it("gives the person a plain message for every admission outcome", () => {
    for (const code of [
      "CLIENT_DEMO_TOO_LARGE",
      "CLIENT_PARSER_BUSY",
      "CLIENT_DEMO_RESOURCE_RISK",
      "CLIENT_WASM_MEMORY_FAILURE",
      "CLIENT_PARSE_TIMEOUT",
      "CLIENT_CANCELLED",
    ] as const) {
      const message = clientParseUserMessage(code);
      expect(message.length).toBeGreaterThan(30);
      expect(message).not.toMatch(/CLIENT_|undefined|NaN/);
    }
    expect(clientParseUserMessage("CLIENT_DEMO_TOO_LARGE")).toContain("128 MiB");
  });

  it("is wired into the service before any Worker and released on every path", () => {
    const service = readFileSync("src/lib/client-parser/clientParser.service.ts", "utf8");
    const admission = service.indexOf("evaluateClientParseAdmission(");
    const slot = service.indexOf("acquireClientParseSlot()");
    const worker = service.indexOf("new Worker(");
    expect(admission).toBeGreaterThan(0);
    expect(slot).toBeGreaterThan(admission);
    expect(worker).toBeGreaterThan(slot);
    expect(service).toContain("slot.release();");
    expect(service).toContain('finish(new ClientParserError("CLIENT_PARSER_BUSY"))');
  });
});
