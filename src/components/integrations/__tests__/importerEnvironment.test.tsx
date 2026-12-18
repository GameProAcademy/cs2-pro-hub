/**
 * Rendered Match Importer card per environment (SSR markup): phones / app windows never get an
 * install or import button; desktop gets the normal flow only with a real bridge answer.
 */
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { I18nProvider } from "@/i18n";
import type { Locale } from "@/i18n/config";
import {
  classifyImportEnvironment,
  type EnvironmentSignals,
} from "@/lib/environment/importEnvironment";
import type { ImportEnvironmentState } from "@/lib/environment/useImportEnvironment";

import { MatchImporterCard } from "../MatchImporter";

const ANDROID =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Mobile Safari/537.36";
const WIN =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36";

function envOf(s: Partial<EnvironmentSignals>, companion: unknown): ImportEnvironmentState {
  return {
    ...classifyImportEnvironment({
      userAgent: WIN,
      maxTouchPoints: 0,
      displayMode: "browser",
      bridge: companion === undefined ? "pending" : companion ? "ok" : "none",
      ...s,
    }),
    companion: companion as ImportEnvironmentState["companion"],
    recheck: () => {},
  };
}

const render = (env: ImportEnvironmentState, locale: Locale = "pt-BR") =>
  renderToStaticMarkup(
    <I18nProvider initialLocale={locale}>
      <MatchImporterCard env={env} />
    </I18nProvider>,
  );

describe("Match Importer card by environment", () => {
  it("phone browser: 'continue on a computer', copy address, NO download/install", () => {
    const html = render(envOf({ userAgent: ANDROID, uaMobile: true }, null));
    expect(html).toContain('data-import-env="use_computer"');
    expect(html).toContain("Importe suas demos pelo computador");
    expect(html).toContain("data-env-copy");
    expect(html).not.toContain("data-importer-store");
    expect(html).not.toContain("data-importer-install");
  });
  it("installed app on a phone: app-specific wording", () => {
    const html = render(
      envOf({ userAgent: ANDROID, uaMobile: true, displayMode: "standalone" }, null),
    );
    expect(html).toContain('data-import-env="use_computer_app"');
    expect(html).toContain("Você está no CS2 INSIGHTS mobile");
    expect(html).not.toContain("data-importer-store");
  });
  it("desktop app window without a bridge: open in the browser", () => {
    const html = render(envOf({ displayMode: "standalone" }, null));
    expect(html).toContain('data-import-env="open_in_browser"');
    expect(html).toContain("data-env-open");
    expect(html).not.toContain("data-importer-store");
  });
  it("desktop app window WITH a bridge: normal flow, no warning", () => {
    const html = render(envOf({ displayMode: "standalone" }, { version: "1.0.0" }));
    expect(html).toContain('data-match-importer="active"');
    expect(html).not.toContain("data-import-env=");
  });
  it("desktop browser without the extension: Chrome Web Store install + re-check (no ZIP)", () => {
    const html = render(envOf({}, null));
    expect(html).toContain('data-match-importer="missing"');
    expect(html).toContain("data-importer-install");
    expect(html).toContain("data-importer-store");
    expect(html).toContain("data-importer-recheck");
    expect(html).toContain(
      "https://chromewebstore.google.com/detail/ofmepknbbknjckefipocnmgecalcdegg",
    );
    expect(html).not.toContain(".zip");
    expect(html).toContain("data-importer-edge");
  });
  it("detecting never claims installed", () => {
    const html = render(envOf({}, undefined));
    expect(html).toContain('data-match-importer="detecting"');
    expect(html).not.toContain("data-importer-install");
  });
  it.each(["en", "es", "fr", "pt-PT"] as Locale[])("phone card is translated (%s)", (locale) => {
    const html = render(envOf({ userAgent: ANDROID, uaMobile: true }, null), locale);
    expect(html).not.toContain("env.use_computer");
    expect(html).not.toContain("Importe suas demos pelo computador");
  });
});
