import { afterEach, describe, expect, it, vi } from "vitest";

const calls: string[] = [];
let delayMs = 0;
vi.mock("@/lib/security/securityEvents.server", () => ({
  recordSecurityEvent: async (e: { type: string }) => {
    await new Promise((r) => setTimeout(r, delayMs));
    calls.push(e.type);
  },
  securityClientHash: async () => "h",
}));

import {
  SECURITY_EVENT_WAIT_MS,
  authenticateDurableWorker,
} from "@/lib/pipeline/durableBridge.server";

const req = (auth?: string) =>
  new Request("https://x.example/api/public/pipeline-worker/claim", {
    method: "POST",
    headers: auth ? { authorization: auth } : {},
  });

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  calls.length = 0;
  delayMs = 0;
});

describe("W6: failed worker auth is recorded before the 401 is returned", () => {
  it("the security event is written by the time the response resolves", async () => {
    vi.stubEnv("DEMO_PIPELINE_BRIDGE_SECRET", "s".repeat(48));
    delayMs = 20;
    const res = await authenticateDurableWorker(req("Bearer wrong"));
    expect(res?.status).toBe(401);
    expect(calls).toEqual(["worker.auth_failed"]);
  });

  it("an accepted request records nothing", async () => {
    vi.stubEnv("DEMO_PIPELINE_BRIDGE_SECRET", "s".repeat(48));
    expect(await authenticateDurableWorker(req(`Bearer ${"s".repeat(48)}`))).toBeNull();
    expect(calls).toEqual([]);
  });

  it("a hung event write cannot hold the 401 past the bound", async () => {
    vi.useFakeTimers();
    vi.stubEnv("DEMO_PIPELINE_BRIDGE_SECRET", "s".repeat(48));
    delayMs = 60_000;
    const pending = authenticateDurableWorker(req("Bearer wrong"));
    await vi.advanceTimersByTimeAsync(SECURITY_EVENT_WAIT_MS);
    const res = await pending;
    expect(res?.status).toBe(401);
    expect(calls).toEqual([]);
  });
});
