/**
 * Match Importer 2.0 on /upload: the compact import area (Steam / Gamers Club / FACEIT) replaces the
 * "how it works" rail, reuses the existing panels and never sends anything by itself; the popup's
 * `?import=<platform>&offer=<id>` is validated and only focuses/marks.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import type { ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { I18nProvider } from "@/i18n";
import { dictionaries, type Locale } from "@/i18n/config";

const env = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));
vi.mock("@tanstack/react-router", async (orig) => {
  const a = await orig<typeof import("@tanstack/react-router")>();
  return {
    ...a,
    Link: ({ children, to, ...rest }: { children: ReactNode; to: string }) => (
      <a href={to} {...rest}>
        {children}
      </a>
    ),
  };
});
vi.mock("@/components/integrations/MatchImporter", async (orig) => {
  const a = await orig<typeof import("@/components/integrations/MatchImporter")>();
  return { ...a, useMatchImporter: () => env.current };
});
vi.mock("@/lib/steamAutoImport.functions", () => ({
  getSteamAutoImportStatus: vi.fn(() => new Promise(() => undefined)),
}));

const { UploadImportHub } = await import("@/components/integrations/UploadImportHub");

const read = (p: string) => readFileSync(p, "utf8");
const LOCALES: Locale[] = ["pt-BR", "pt-PT", "en", "es", "fr"];
const OFFER = "0f0e0d0c-aaaa-4bbb-8ccc-000000000001";

function html(
  node: ReactNode,
  {
    companion,
    offers,
    steamEnabled,
    locale = "pt-BR",
    action = "use_extension",
  }: {
    companion: unknown;
    offers?: unknown[];
    steamEnabled?: boolean;
    locale?: Locale;
    action?: string;
  },
) {
  env.current = { companion, recommendedAction: action };
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  const version = (companion as { version?: string } | null)?.version ?? null;
  if (offers) qc.setQueryData(["faceit-import", "offers", version], offers);
  if (steamEnabled !== undefined)
    qc.setQueryData(["steam-import", "status"], { enabled: steamEnabled });
  return renderToString(
    <QueryClientProvider client={qc}>
      <I18nProvider initialLocale={locale}>{node}</I18nProvider>
    </QueryClientProvider>,
  ).replaceAll("<!-- -->", "");
}
const companion = { version: "1.2.0", faceitOffers: async () => [] };

describe("/upload import area", () => {
  it("three compact platform cards; extension active; FACEIT shows the ready count", () => {
    const h = html(<UploadImportHub />, {
      companion,
      offers: [{ offerId: OFFER, fileName: "x.dem.zst", size: 1, at: 1 }],
      steamEnabled: true,
    });
    expect(h).toContain('data-import-extension="active"');
    expect([...h.matchAll(/data-import-platform="([a-z]+)"/g)].map((m) => m[1])).toEqual([
      "steam",
      "gamersclub",
      "faceit",
    ]);
    expect(h).toContain('data-import-faceit-ready="1"');
    expect(h).toContain("1 pronta(s)");
    expect(h).toMatch(/href="\/steam-import"[^>]*data-import-open="steam"/);
    expect(h).not.toContain("data-import-from-extension");
  });

  it("without the extension: install link, import buttons disabled, store steps kept reachable", () => {
    const h = html(<UploadImportHub />, { companion: null, steamEnabled: false });
    expect(h).toContain('data-import-extension="missing"');
    expect(h).toContain("data-import-install");
    expect(h).toMatch(/<button[^>]*disabled=""[^>]*data-import-open="gamersclub"/);
    expect(h).toMatch(/href="\/connected-accounts"[^>]*data-import-open="steam"/);
    expect(h).toContain("data-import-help");
  });

  it("phones/tablets: marked unavailable, never offers the extension", () => {
    const h = html(<UploadImportHub />, { companion: null, action: "use_computer" });
    expect(h).toContain('data-import-extension="unavailable"');
    expect(h).not.toContain("data-import-install");
  });

  it("arriving from the popup focuses that platform and says the player confirms below", () => {
    const h = html(<UploadImportHub focus="faceit" offer={OFFER} />, { companion, offers: [] });
    expect(h).toContain("data-import-from-extension");
    expect(h).toMatch(/data-import-platform="faceit"[^>]*data-import-focused=""/);
  });

  it("reuses the existing panels (one shared import layer) and never sends by itself", () => {
    const src = read("src/components/integrations/UploadImportHub.tsx");
    expect(src).toContain("<FaceitImportPanel env={env} highlightOfferId={offer} />");
    expect(src).toContain("<GamersClubImportPanel env={env} />");
    const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    expect(code).not.toMatch(/submitDemo|importFaceitOffer|acquireGamersClubDemos|\.mutate\(/);
    // the popup's choice only opens the dialog
    expect(src).toContain("setOpen((cur) => cur ?? focus)");
    const panel = read("src/components/integrations/MatchImporter.tsx");
    expect(panel).toContain("highlightOfferId?: string | undefined;");
    expect(panel).toContain(
      'data-faceit-highlight={o.offerId === highlightOfferId ? "" : undefined}',
    );
  });

  it("the /upload search accepts only the 3 platforms and a UUID offer for FACEIT", () => {
    const route = read("src/routes/_authenticated/upload.tsx");
    expect(route).toContain("(IMPORT_PLATFORMS as readonly string[]).includes(platform)");
    expect(route).toContain(
      'if (out.import === "faceit" && typeof offer === "string" && UUID.test(offer))',
    );
    // frozen upload flow untouched
    expect(route).toContain("<DemoIngestPanel identifyJobId={identify} />");
  });

  it("texts in all 5 locales", () => {
    for (const l of LOCALES) {
      const h = html(<UploadImportHub />, { companion, offers: [], locale: l });
      expect(h, l).toContain((dictionaries[l] as Record<string, string>)["m3.imp.title"]!);
    }
  });
});
