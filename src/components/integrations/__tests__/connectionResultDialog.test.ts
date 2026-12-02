import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { vgl5PtBR } from "@/i18n/locales/vgl5/pt-BR";

import { connectionResultText } from "../ConnectionResultDialog";

const read = (p: string) => readFileSync(new URL(`../../../../${p}`, import.meta.url), "utf8");

describe("connection result popup", () => {
  it("errors use the existing public reason messages", () => {
    expect(
      connectionResultText({ platform: "steam", status: "error", reason: "duplicate_account" }),
    ).toEqual({ title: "conn.steam.errorTitle", body: "steam.reason.duplicate_account" });
    expect(
      connectionResultText({ platform: "faceit", status: "error", reason: "cancelled" }).body,
    ).toBe("faceit.reason.cancelled");
    // Anything that is not a plain reason code never reaches the UI as a key.
    expect(
      connectionResultText({ platform: "steam", status: "error", reason: "<b>x</b>" }).body,
    ).toBe("steam.reason.error");
    expect(connectionResultText({ platform: "steam", status: "error" }).body).toBe(
      "steam.reason.error",
    );
  });

  it("Gamers Club says saved / removed — never 'connected' or 'verified'", () => {
    expect(connectionResultText({ platform: "gamersclub", status: "success" }).title).toBe(
      "conn.gc.successTitle",
    );
    expect(
      connectionResultText({ platform: "gamersclub", status: "success", removed: true }).title,
    ).toBe("conn.gc.removedTitle");
    const dict = vgl5PtBR as Record<string, string>;
    expect(dict["conn.gc.successBody"]).toMatch(/não prova/i);
    expect(`${dict["conn.gc.successTitle"]}`).not.toMatch(/conectad|verificad/i);
    expect(connectionResultText({ platform: "gamersclub", status: "error" }).body).toBe(
      "vgl52.gc.saveError",
    );
  });

  it("is wired where results happen and keeps the existing success overlay", () => {
    const profile = read("src/routes/_authenticated/profile.tsx");
    expect(profile).toMatch(/steam_error[\s\S]{0,40}faceit_error/);
    expect(profile).toMatch(/<ConnectionResultDialog result=\{callbackError\}/);
    expect(profile).toMatch(/<ConnectionSuccessOverlay/);
    expect(profile).toMatch(/searchParams\.delete\("reason"\)/);
    for (const f of ["SteamPanel", "FaceitPanel", "GamersClubAccountCard"]) {
      expect(read(`src/components/integrations/${f}.tsx`)).toMatch(
        /<ConnectionResultDialog result=\{popup\}/,
      );
    }
  });

  it("closes by itself after the same 8 s as the success overlay", () => {
    const dialog = read("src/components/integrations/ConnectionResultDialog.tsx");
    expect(dialog).toMatch(/setTimeout\(\(\) => closeRef\.current\(\), SUCCESS_OVERLAY_MS\)/);
    expect(dialog).toMatch(/\}, \[result\]\);/);
    expect(read("src/components/feedback/ConnectionSuccessOverlay.tsx")).toContain(
      "export const SUCCESS_OVERLAY_MS = 8000;",
    );
  });
});
