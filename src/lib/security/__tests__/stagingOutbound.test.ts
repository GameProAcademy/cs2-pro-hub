import { afterEach, describe, expect, it, vi } from "vitest";

import {
  isStagingRuntime,
  stagingRecipientAllowed,
  stagingSenderAllowed,
} from "../stagingOutbound";

afterEach(() => vi.unstubAllEnvs());

describe("W6 — staging outbound guard", () => {
  it("production (no STAGING_GATE) is unaffected", () => {
    expect(isStagingRuntime({})).toBe(false);
    expect(stagingRecipientAllowed("anyone@gmail.com", {})).toBe(true);
    expect(stagingSenderAllowed({})).toBe(true);
  });

  it("staging with no allowlist sends nothing (fail closed)", () => {
    const env = { STAGING_GATE: "1" };
    expect(stagingRecipientAllowed("teste@gamepro.academy", env)).toBe(false);
    expect(stagingRecipientAllowed("", env)).toBe(false);
  });

  it("staging allowlist: exact addresses and @domain, case-insensitive, no suffix tricks", () => {
    const env = {
      STAGING_GATE: "1",
      STAGING_EMAIL_ALLOWLIST: " @gamepro.academy , Tester@Live.com ",
    };
    expect(stagingRecipientAllowed("teste@gamepro.academy", env)).toBe(true);
    expect(stagingRecipientAllowed("TESTER@live.com", env)).toBe(true);
    expect(stagingRecipientAllowed("real.player@gmail.com", env)).toBe(false);
    expect(stagingRecipientAllowed("x@evil-gamepro.academy", env)).toBe(false);
    expect(stagingRecipientAllowed("x@gamepro.academy.evil.com", env)).toBe(false);
    expect(stagingRecipientAllowed("other@live.com", env)).toBe(false);
    expect(stagingRecipientAllowed("@gamepro.academy", env)).toBe(false);
  });

  it("Sender is off in staging unless STAGING_SENDER_ENABLED=1", () => {
    expect(stagingSenderAllowed({ STAGING_GATE: "1" })).toBe(false);
    expect(stagingSenderAllowed({ STAGING_GATE: "1", STAGING_SENDER_ENABLED: "true" })).toBe(false);
    expect(stagingSenderAllowed({ STAGING_GATE: "1", STAGING_SENDER_ENABLED: "1" })).toBe(true);
  });

  it("dispatch: a blocked staging recipient never reaches the provider or the database", async () => {
    vi.stubEnv("STAGING_GATE", "1");
    vi.stubEnv("STAGING_EMAIL_ALLOWLIST", "@gamepro.academy");
    const { sendTransactionalEmail } = await import("@/lib/email/email.dispatch.server");
    const send = vi.fn();
    const out = await sendTransactionalEmail(
      {
        to: "real.player@gmail.com",
        subject: "s",
        html: "<p>x</p>",
        text: "x",
        kind: "account_reminder",
        idempotencyKey: "staging-guard-test-1",
      } as never,
      { provider: { id: "test", sendTransactionalEmail: send } as never, persist: true },
    );
    expect(out).toEqual({ status: "skipped", reason: "staging_blocked" });
    expect(send).not.toHaveBeenCalled();
  });

  it("marketing provider is the not-configured one in staging", async () => {
    vi.stubEnv("STAGING_GATE", "1");
    vi.stubEnv("SENDER_API_TOKEN", "would-be-a-real-token");
    const { getMarketingProvider, createSenderProvider } =
      await import("@/lib/marketing/sender.server");
    expect(getMarketingProvider()).toBe(createSenderProvider(undefined));
  });
});
