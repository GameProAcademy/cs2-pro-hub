import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { visibleSlice } from "@/components/common/ShowMore";
import { CAPABILITIES } from "@/components/integrations/CapabilityList";
import { en } from "@/i18n/locales/en";
import { es } from "@/i18n/locales/es";
import { fr } from "@/i18n/locales/fr";
import { ptBR } from "@/i18n/locales/pt-BR";
import { ptPT } from "@/i18n/locales/pt-PT";

const read = (p: string) => readFileSync(resolve(p), "utf8");
const DICTS = [ptBR, en, es, fr, ptPT] as Array<Record<string, string>>;

describe("Mission 2 — lists behind See more", () => {
  it("shows the first N and everything when expanded, order unchanged", () => {
    const items = [1, 2, 3, 4, 5, 6, 7, 8, 9];
    expect(visibleSlice(items, 7, false)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(visibleSlice(items, 7, true)).toEqual(items);
    expect(visibleSlice([1, 2], 4, false)).toEqual([1, 2]);
  });
  it("weapon ranking starts at 7, processing history at 4", () => {
    expect(read("src/components/arsenal/ArsenalPage.tsx")).toContain("initialVisible={7}");
    expect(read("src/components/pipeline/DemoIngestPanel.tsx")).toContain("HISTORY_INITIAL = 4");
  });
});

describe("Mission 2 — copy", () => {
  it("map button reads 'Ask about this map' and sits inside the map card", () => {
    expect(ptBR["vgl71.ask.map"]).toBe("Perguntar sobre este mapa");
    expect(en["vgl71.ask.map"]).toBe("Ask about this map");
    expect(read("src/components/cs2/MapIdentity.tsx")).toContain("data-map-identity-action");
  });
  it("integration texts updated in the 5 locales and shared by setup and accounts", () => {
    for (const d of DICTS) {
      for (const k of [...CAPABILITIES.steam, ...CAPABILITIES.faceit]) expect(d[k], k).toBeTruthy();
      expect(d["faceit.notice"]).not.toMatch(/demo/i);
      expect(d["vgl52.gc.notice"]).toBeTruthy();
      expect(d["onb.faceit.b3"]).toBeUndefined();
      expect(d["steam.note.identityOnly"]).toBeUndefined();
    }
    expect(ptBR["vgl52.gc.notice"]).toBe(
      "O link fica salvo como informado por você e contribui para a verificação do seu perfil.",
    );
    expect(ptBR["onb.ext.body"]).toBe(
      "A extensão para navegador de computador ajuda a encontrar e enviar as demos de forma automática.",
    );
    expect(read("src/components/integrations/SteamPanel.tsx")).toContain(
      '<CapabilityList kind="steam" />',
    );
    expect(read("src/components/integrations/FaceitPanel.tsx")).toContain(
      '<CapabilityList kind="faceit" />',
    );
  });
  it("upload no longer shows the identity confidence strip", () => {
    expect(read("src/components/pipeline/DataSourcesBoard.tsx")).not.toContain(
      't("identity.confidence")',
    );
  });
  it("notifications page hides the preferences box", () => {
    expect(read("src/routes/_authenticated/notifications.tsx")).not.toContain(
      "<NotificationPreferences",
    );
  });
  it("admin console signs out with the shared mechanism and uses the app Brand", () => {
    const shell = read("src/components/admin/AdminShell.tsx");
    expect(shell).toContain("data-admin-logout");
    expect(shell).toContain("useSignOut");
    expect(shell).toContain('<Brand to="/admin"');
  });
});
