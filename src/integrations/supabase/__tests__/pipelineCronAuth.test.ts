import { afterEach, describe, expect, it, vi } from "vitest";

const events: Array<{ type: string; source: string; context?: Record<string, unknown> }> = [];
let eventDelayMs = 0;
let dbAnswer: { data: unknown; error: unknown } = { data: false, error: null };

vi.mock("@/lib/security/securityEvents.server", () => ({
  recordSecurityEvent: async (e: {
    type: string;
    source: string;
    context?: Record<string, unknown>;
  }) => {
    await new Promise((r) => setTimeout(r, eventDelayMs));
    events.push(e);
  },
  securityClientHash: async () => "a".repeat(32),
}));
vi.mock("../client.server", () => ({
  supabaseAdmin: { rpc: async () => dbAnswer },
}));

import {
  CRON_AUTH_EVENT_WAIT_MS,
  authenticatePipelineCronRequest,
} from "../pipeline-cron-auth.server";

const req = (auth?: string) =>
  new Request("https://x.example/api/public/pipeline-cron", {
    method: "POST",
    headers: auth ? { authorization: auth } : {},
  });

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  events.length = 0;
  eventDelayMs = 0;
  dbAnswer = { data: false, error: null };
});

describe("W6 — scheduler endpoint authentication", () => {
  it("missing bearer: 401 and a cron.auth_failed event written before the answer", async () => {
    eventDelayMs = 20;
    const res = await authenticatePipelineCronRequest(req());
    expect(res?.status).toBe(401);
    expect(events).toEqual([
      expect.objectContaining({
        type: "cron.auth_failed",
        source: "pipeline",
        context: { reason: "missing" },
      }),
    ]);
  });

  it("wrong secret: 401 + event; the supplied value is never recorded", async () => {
    const res = await authenticatePipelineCronRequest(req("Bearer wrong-secret-value-123"));
    expect(res?.status).toBe(401);
    expect(events).toHaveLength(1);
    expect(JSON.stringify(events)).not.toContain("wrong-secret-value-123");
    expect(events[0]?.context).toEqual({ reason: "invalid" });
  });

  it("database secret accepted: no event", async () => {
    dbAnswer = { data: true, error: null };
    expect(await authenticatePipelineCronRequest(req("Bearer db-secret"))).toBeNull();
    expect(events).toEqual([]);
  });

  it("legacy env secret accepted (constant-time path): no event", async () => {
    vi.stubEnv("LOVABLE_CRON_SECRET", "legacy-secret-xyz");
    expect(await authenticatePipelineCronRequest(req("Bearer legacy-secret-xyz"))).toBeNull();
    expect(events).toEqual([]);
  });

  it("database error stays 500 (no event, configuration problem)", async () => {
    dbAnswer = { data: null, error: { code: "XX000" } };
    const res = await authenticatePipelineCronRequest(req("Bearer anything"));
    expect(res?.status).toBe(500);
    expect(events).toEqual([]);
  });

  it("a hung event write cannot hold the 401 past the bound", async () => {
    vi.useFakeTimers();
    eventDelayMs = 60_000;
    const pending = authenticatePipelineCronRequest(req("Bearer wrong"));
    await vi.advanceTimersByTimeAsync(CRON_AUTH_EVENT_WAIT_MS);
    expect((await pending)?.status).toBe(401);
  });
});
