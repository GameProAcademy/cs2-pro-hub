import { describe, expect, it } from "vitest";

import { steamCodesState, steamExtensionState } from "../methods";

describe("Steam Dual Connect — method states", () => {
  it("codes method", () => {
    expect(steamCodesState(null)).toBe("not_configured");
    expect(steamCodesState("revoked")).toBe("not_configured");
    expect(steamCodesState("active")).toBe("configured");
    expect(steamCodesState("paused")).toBe("configured");
    expect(steamCodesState("invalid")).toBe("needs_auth");
    expect(steamCodesState("cursor_expired")).toBe("needs_auth");
  });

  const companion = { version: "1.0.0" };
  it("extension method is independent of the codes", () => {
    // No codes anywhere in the inputs: the extension state never depends on them.
    expect(steamExtensionState({ blocked: false, companion, running: false, last: null })).toBe(
      "installed",
    );
  });
  it("phones / app windows without a bridge are 'desktop only', whatever the bridge says", () => {
    expect(steamExtensionState({ blocked: true, companion, running: false, last: null })).toBe(
      "desktop_only",
    );
  });
  it("never 'installed' without an answer", () => {
    expect(
      steamExtensionState({ blocked: false, companion: undefined, running: false, last: null }),
    ).toBe("detecting");
    expect(
      steamExtensionState({ blocked: false, companion: null, running: false, last: null }),
    ).toBe("not_installed");
  });
  it("running, done, session and recoverable errors", () => {
    expect(steamExtensionState({ blocked: false, companion, running: true, last: null })).toBe(
      "running",
    );
    expect(
      steamExtensionState({
        blocked: false,
        companion,
        running: false,
        last: { ok: true, failed: 0 },
      }),
    ).toBe("done");
    expect(
      steamExtensionState({
        blocked: false,
        companion,
        running: false,
        last: { ok: true, failed: 1 },
      }),
    ).toBe("error");
    expect(
      steamExtensionState({
        blocked: false,
        companion,
        running: false,
        last: { ok: false, code: "STEAM_LOGIN_REQUIRED" },
      }),
    ).toBe("session_unavailable");
    expect(
      steamExtensionState({
        blocked: false,
        companion,
        running: false,
        last: { ok: false, code: "TIMEOUT" },
      }),
    ).toBe("error");
  });
});
