import { describe, expect, it } from "vitest";

import { PASS_REQUIRED_ERROR, assertInsightsAccess } from "../requireInsightsAccess";
import { passFreePath } from "@/components/pass/PassGate";

const client = (data: unknown, error: unknown = null) => ({
  rpc: async () => ({ data, error }),
});

describe("GamePro paywall (server)", () => {
  it("lets through only when the database says granted", async () => {
    await expect(assertInsightsAccess(client("granted"))).resolves.toBeUndefined();
    await expect(assertInsightsAccess(client("subscription_required"))).rejects.toThrow(
      PASS_REQUIRED_ERROR,
    );
  });
  it("a failed or odd read never unlocks", async () => {
    await expect(assertInsightsAccess(client(null, { message: "down" }))).rejects.toThrow(
      PASS_REQUIRED_ERROR,
    );
    await expect(assertInsightsAccess(client(true))).rejects.toThrow(PASS_REQUIRED_ERROR);
    await expect(
      assertInsightsAccess({
        rpc: () => {
          throw new Error("boom");
        },
      }),
    ).rejects.toThrow(PASS_REQUIRED_ERROR);
  });
});

describe("GamePro paywall (routing)", () => {
  it("account pages stay reachable without the Pass; analysis pages do not", () => {
    expect(passFreePath("/profile")).toBe(true);
    expect(passFreePath("/settings/security")).toBe(true);
    expect(passFreePath("/support")).toBe(true);
    expect(passFreePath("/matches")).toBe(false);
    expect(passFreePath("/coach")).toBe(false);
    expect(passFreePath("/profiles-evil")).toBe(false);
  });
});
