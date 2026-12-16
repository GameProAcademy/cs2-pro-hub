import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/security/securityEvents.server", () => ({
  recordSecurityEvent: async () => undefined,
  securityClientHash: async () => "h",
}));

import {
  authenticateDurableWorker,
  expectedBridgeDigest,
} from "@/lib/pipeline/durableBridge.server";

const SECRET = "b".repeat(48);
const HASH = createHash("sha256").update(SECRET).digest("hex");
const req = (auth?: string) =>
  new Request("https://x.example/api/public/pipeline-worker/claim", {
    method: "POST",
    headers: auth ? { authorization: auth } : {},
  });
afterEach(() => vi.unstubAllEnvs());

describe("bridge worker authentication", () => {
  it("plain secret keeps working (production unchanged)", async () => {
    vi.stubEnv("DEMO_PIPELINE_BRIDGE_SECRET", SECRET);
    expect(await authenticateDurableWorker(req(`Bearer ${SECRET}`))).toBeNull();
    expect((await authenticateDurableWorker(req(`Bearer ${SECRET}x`)))?.status).toBe(401);
  });
  it("hash-only configuration accepts the secret whose SHA-256 matches", async () => {
    vi.stubEnv("DEMO_PIPELINE_BRIDGE_SECRET", "");
    vi.stubEnv("DEMO_PIPELINE_BRIDGE_SECRET_SHA256", HASH.toUpperCase());
    expect(await authenticateDurableWorker(req(`Bearer ${SECRET}`))).toBeNull();
    expect((await authenticateDurableWorker(req(`Bearer ${HASH}`)))?.status).toBe(401);
    expect(await authenticateDurableWorker(req())).toBeTruthy();
  });
  it("nothing or a malformed hash configured -> every request refused", async () => {
    expect(expectedBridgeDigest({})).toBeNull();
    expect(expectedBridgeDigest({ DEMO_PIPELINE_BRIDGE_SECRET_SHA256: "abc" })).toBeNull();
    vi.stubEnv("DEMO_PIPELINE_BRIDGE_SECRET", "");
    vi.stubEnv("DEMO_PIPELINE_BRIDGE_SECRET_SHA256", "zz");
    expect((await authenticateDurableWorker(req(`Bearer ${SECRET}`)))?.status).toBe(401);
  });
});
