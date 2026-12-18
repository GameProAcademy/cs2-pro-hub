import { describe, expect, it } from "vitest";

import {
  EMAIL_SELF_TEST_RECIPIENTS,
  buildSelfTestCases,
  runEmailSelfTest,
} from "../emailSelfTest.server";

describe("W7 — e-mail self-test", () => {
  it("renders every app template, each marked [TESTE] with html and text", () => {
    const cases = buildSelfTestCases();
    expect(cases.length).toBe(26);
    expect(new Set(cases.map((c) => c.id)).size).toBe(cases.length);
    for (const c of cases) {
      expect(c.subject.startsWith("[TESTE] ")).toBe(true);
      expect(c.html.length).toBeGreaterThan(100);
      expect(c.text.length).toBeGreaterThan(10);
    }
  });

  it("refuses any recipient outside the test allowlist and reports provider outcomes", async () => {
    const sent: string[] = [];
    const transport = {
      id: "fake",
      sendTransactionalEmail: async (m: { to: string; idempotencyKey: string }) => {
        sent.push(m.to);
        return { status: "accepted" as const, providerId: "fake", messageId: null };
      },
    };
    await expect(runEmailSelfTest(transport, "someone@example.com", "r")).rejects.toThrow(
      "RECIPIENT_NOT_ALLOWED",
    );
    expect(sent).toHaveLength(0);
    const results = await runEmailSelfTest(transport, EMAIL_SELF_TEST_RECIPIENTS[0], "r", {
      spacingMs: 0,
    });
    expect(results.every((r) => r.status === "accepted")).toBe(true);
    expect(new Set(sent)).toEqual(new Set([EMAIL_SELF_TEST_RECIPIENTS[0]]));
  });

  it("paces sends and can resend only selected templates", async () => {
    const waits: number[] = [];
    const transport = {
      id: "fake",
      sendTransactionalEmail: async () => ({
        status: "accepted" as const,
        providerId: "fake",
        messageId: null,
      }),
    };
    const results = await runEmailSelfTest(transport, EMAIL_SELF_TEST_RECIPIENTS[0], "r2", {
      only: ["reminder_1", "team_invite"],
      sleep: async (ms) => {
        waits.push(ms);
      },
    });
    expect(results.map((r) => r.id).sort()).toEqual(["reminder_1", "team_invite"]);
    expect(waits).toEqual([4000]);
  });
});
