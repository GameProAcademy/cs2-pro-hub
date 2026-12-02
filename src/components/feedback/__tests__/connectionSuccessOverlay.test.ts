/** Link success overlay: wired to both callbacks, translated, self-dismissing, motion-safe. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { dictionaries } from "@/i18n/config";

const overlay = readFileSync("src/components/feedback/ConnectionSuccessOverlay.tsx", "utf8");
const css = readFileSync("src/styles.css", "utf8");

describe("ConnectionSuccessOverlay", () => {
  it("is shown only for a successful Steam or FACEIT callback", () => {
    // The callbacks still land on /profile, which forwards to /connected-accounts (where it renders).
    const profile = readFileSync("src/routes/_authenticated/profile.tsx", "utf8");
    expect(profile).toMatch(
      /to: "\/connected-accounts"[\s\S]{0,120}connection: search\.connection/,
    );
    const page = readFileSync("src/routes/_authenticated/connected-accounts.tsx", "utf8");
    expect(page).toContain('search.connection === "steam_success"');
    expect(page).toContain('search.connection === "faceit_success"');
    const analysis = readFileSync("src/routes/_authenticated/analysis.tsx", "utf8");
    expect(analysis).toContain(
      'provider={search.connection === "faceit_success" ? "faceit" : null}',
    );
  });

  it("dismisses itself, on click and on Escape, and only celebrates once", () => {
    // The owner asked for 8 seconds on screen (2026-12-02; was 6 s).
    expect(overlay).toContain("export const SUCCESS_OVERLAY_MS = 8000;");
    expect(overlay).toContain('e.key === "Escape"');
    expect(overlay).toContain('onClick={() => setPhase("out")}');
    expect(overlay).toContain('url.searchParams.delete("connection")');
    expect(overlay).toContain('role="status"');
  });

  it("stays on screen after the URL is cleaned (regression: it vanished after ~1 s in production)", () => {
    // Cleaning `?connection=` makes the page pass provider=null; the overlay must keep what it shows
    // and its 8 s timer must not be cancelled by that change.
    expect(overlay).toMatch(/const \[shown, setShown\] = useState/);
    expect(overlay).toMatch(/if \(!shown \|\| phase === "gone"\) return null;/);
    expect(overlay).toMatch(
      /setTimeout\(\(\) => setPhase\("out"\), SUCCESS_OVERLAY_MS\);[\s\S]{0,120}\}, \[shown, phase\]\);/,
    );
    expect(overlay).not.toMatch(/SUCCESS_OVERLAY_MS\);[\s\S]{0,120}\}, \[provider\]\);/);
  });

  it("has a frosted backdrop and respects reduced motion", () => {
    expect(overlay).toContain("backdrop-blur");
    expect(css).toContain("@media (prefers-reduced-motion: reduce)");
    expect(css).toContain("cs-success-check");
  });

  it("is translated in all five languages", () => {
    for (const [locale, dict] of Object.entries(dictionaries)) {
      const text = (dict as Record<string, string>)["link.success.title"];
      expect(text, locale).toBeTruthy();
    }
  });
});
