/**
 * CONTAS CONECTADAS — integration hub (Steam, Gamers Club, FACEIT) for EVERY player.
 *
 * It reuses the existing connection components unchanged (Steam OpenID card, FACEIT OAuth card,
 * Gamers Club link card) and their rules (a linked Steam cannot be swapped). Import features are
 * gated server-side (Steam: STEAM_AUTOIMPORT_ENABLED, Gamers Club: GC_IMPORT_ENABLED; while off only
 * master admins see them).
 *
 * The Steam/FACEIT callbacks still land on /profile?connection=…; the profile forwards them here, so
 * the result popups (8 s, latched — #489/#490) are shown on this page.
 */
import { createFileRoute } from "@tanstack/react-router";
import { Download } from "lucide-react";
import { useState, type ReactNode } from "react";

import { PageHeader } from "@/components/common/PageHeader";
import { ConnectionSuccessOverlay } from "@/components/feedback/ConnectionSuccessOverlay";
import { ConnectedAccountsSummary } from "@/components/integrations/ConnectedAccountsSummary";
import {
  ConnectionResultDialog,
  type ConnectionResult,
} from "@/components/integrations/ConnectionResultDialog";
import { FaceitPanel } from "@/components/integrations/FaceitPanel";
import { GamersClubAccountCard } from "@/components/integrations/GamersClubAccountCard";
import { extensionBlocked } from "@/components/integrations/ImporterEnvironment";
import {
  FaceitImportPanel,
  GamersClubImportPanel,
  MatchImporterCard,
  useMatchImporter,
} from "@/components/integrations/MatchImporter";
import { SteamPanel } from "@/components/integrations/SteamPanel";
import { AppShell } from "@/components/layout/AppShell";
import { useT } from "@/i18n";

type Connection = "steam_success" | "steam_error" | "faceit_success" | "faceit_error";
export interface ConnectedAccountsSearch {
  connection?: Connection;
  reason?: string;
}

export function parseConnectionSearch(search: Record<string, unknown>): ConnectedAccountsSearch {
  const connection = search["connection"];
  const reason = search["reason"];
  return {
    ...(connection === "steam_success" ||
    connection === "steam_error" ||
    connection === "faceit_success" ||
    connection === "faceit_error"
      ? { connection }
      : {}),
    ...(typeof reason === "string" && /^[a-z_]{1,40}$/.test(reason) ? { reason } : {}),
  };
}

export const Route = createFileRoute("/_authenticated/connected-accounts")({
  validateSearch: (search: Record<string, unknown>): ConnectedAccountsSearch =>
    parseConnectionSearch(search),
  head: () => ({
    meta: [
      { title: "Contas Conectadas — CS2 INSIGHTS" },
      {
        name: "description",
        content:
          "Conecte suas plataformas competitivas e mantenha suas partidas sincronizadas com o CS2 INSIGHTS.",
      },
    ],
  }),
  component: ConnectedAccountsPage,
});

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section
      // Target of the "Conectar / Gerenciar" buttons of /profile?tab=accounts.
      id={`${id}-section`}
      aria-labelledby={`${id}-title`}
      className="scroll-mt-24 space-y-3"
      data-connected-section={id}
    >
      <h2
        id={`${id}-title`}
        className="flex items-center gap-2 font-mono text-xs uppercase tracking-[0.2em] text-primary"
      >
        <span aria-hidden className="h-3 w-1 -skew-x-12 rounded-sm bg-primary" />
        {title}
      </h2>
      {children}
    </section>
  );
}

function ConnectedAccountsPage() {
  const t = useT();
  const search = Route.useSearch();
  const env = useMatchImporter();

  const steamCallback = search.connection?.startsWith("steam_")
    ? {
        status: search.connection === "steam_success" ? ("success" as const) : ("error" as const),
        ...(search.reason ? { reason: search.reason } : {}),
      }
    : undefined;
  const faceitCallback = search.connection?.startsWith("faceit_")
    ? {
        status: search.connection === "faceit_success" ? ("success" as const) : ("error" as const),
        ...(search.reason ? { reason: search.reason } : {}),
      }
    : undefined;
  const [callbackError, setCallbackError] = useState<ConnectionResult | null>(() =>
    search.connection === "steam_error" || search.connection === "faceit_error"
      ? {
          platform: search.connection === "steam_error" ? "steam" : "faceit",
          status: "error",
          ...(search.reason ? { reason: search.reason } : {}),
        }
      : null,
  );
  const closeCallbackError = () => {
    setCallbackError(null);
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete("connection");
      url.searchParams.delete("reason");
      window.history.replaceState(window.history.state, "", url.toString());
    } catch {
      /* ignore */
    }
  };

  return (
    <AppShell>
      <ConnectionResultDialog result={callbackError} onClose={closeCallbackError} />
      <ConnectionSuccessOverlay
        provider={
          search.connection === "steam_success"
            ? "steam"
            : search.connection === "faceit_success"
              ? "faceit"
              : null
        }
      />
      <div className="space-y-8" data-connected-accounts>
        <PageHeader
          eyebrow={t("conacc.eyebrow")}
          title={t("conacc.title")}
          description={t("conacc.description")}
        />
        <ConnectedAccountsSummary companion={env.companion} desktopOnly={extensionBlocked(env)} />
        <MatchImporterCard env={env} />

        <Section id="steam" title="Steam">
          <SteamPanel callback={steamCallback} />
        </Section>

        <Section id="gamersclub" title="Gamers Club">
          {/* VGLX: one Gamers Club card — account link and demo import together. */}
          <GamersClubAccountCard>
            <h3 className="mb-3 flex items-center gap-2 font-display text-base font-semibold text-foreground">
              <Download className="size-4 text-primary" aria-hidden />
              {t("gcimp.title")}
            </h3>
            <GamersClubImportPanel env={env} />
          </GamersClubAccountCard>
        </Section>

        <Section id="faceit" title="FACEIT">
          {/* Owner request 2026-12-18: one FACEIT card — connection, automatic matches and the
            demo import (step 3) together, like the Gamers Club card. */}
          <div id="faceit" className="min-w-0">
            <FaceitPanel
              callback={faceitCallback}
              demoImport={<FaceitImportPanel env={env} hideHow />}
            />
          </div>
        </Section>
      </div>
    </AppShell>
  );
}
