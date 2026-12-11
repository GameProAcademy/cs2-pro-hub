import { createFileRoute } from "@tanstack/react-router";
import { useRef } from "react";

import { ChartCard } from "@/components/common/ChartCard";
import { PageHeader } from "@/components/common/PageHeader";
import { AppShell } from "@/components/layout/AppShell";
import { DemoIngestPanel } from "@/components/pipeline/DemoIngestPanel";
import { DataSourcesBoard } from "@/components/pipeline/DataSourcesBoard";
import {
  IMPORT_PLATFORMS,
  UploadImportHub,
  type ImportPlatform,
} from "@/components/integrations/UploadImportHub";
import { useT } from "@/i18n";

interface UploadSearch {
  /** PR5: open the upload modal on the identification step for this job. */
  identify?: string;
  /** Match Importer 2.0: the extension popup's platform (opens that import panel; never sends). */
  import?: ImportPlatform;
  /** FACEIT offer the player picked in the popup (marked in the list; never sent automatically). */
  offer?: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const Route = createFileRoute("/_authenticated/upload")({
  validateSearch: (search: Record<string, unknown>): UploadSearch => {
    const out: UploadSearch = {};
    const identify = search["identify"];
    if (typeof identify === "string" && UUID.test(identify)) out.identify = identify;
    const platform = search["import"];
    if (typeof platform === "string" && (IMPORT_PLATFORMS as readonly string[]).includes(platform))
      out.import = platform as ImportPlatform;
    const offer = search["offer"];
    if (out.import === "faceit" && typeof offer === "string" && UUID.test(offer)) out.offer = offer;
    return out;
  },
  head: () => ({
    meta: [
      { title: "Analisar meu jogo — CS2 PRO INSIGHTS" },
      {
        name: "description",
        content:
          "Envie a demo .dem de uma partida sua de CS2 para gerar diagnóstico e plano de treino.",
      },
      { property: "og:title", content: "Analisar meu jogo — CS2 PRO INSIGHTS" },
      {
        property: "og:description",
        content: "Envie a demo .dem de uma partida sua para análise de performance.",
      },
    ],
  }),
  component: AnalyzePage,
});

/** One path: the real demo ingestion (UX-1 R-19). */
function AnalyzePage() {
  const t = useT();
  const { identify, import: importFocus, offer } = Route.useSearch();
  const intakeRef = useRef<HTMLDivElement>(null);

  return (
    <AppShell>
      <div className="space-y-8">
        <PageHeader
          eyebrow={t("analyze.eyebrow")}
          title={t("analyze.title")}
          description={t("analyze.description")}
        />

        {/* UX-1 R-19: one path — the real demo ingestion. The interface-only "no demo" intake and
            the engineering status card are gone; nothing the player could use was removed. */}
        {/* Match Importer 2.0: ≥1280 px the compact import area is a column next to the intake
            (where "how it works" used to be); below that width it follows the intake. */}
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_20rem] xl:items-start">
          <div ref={intakeRef} tabIndex={-1} className="scroll-mt-24 outline-none">
            <ChartCard
              title={t("analyze.intake.title")}
              subtitle={t("analyze.intake.subtitle")}
              icon="rounds"
              showDemoTag={false}
            >
              <DemoIngestPanel identifyJobId={identify} />
            </ChartCard>
          </div>

          {/* The aside stretches over the intake row only (self-stretch) and is the containing
              block of the sticky wrapper, so the column follows the scroll while the intake row is
              on screen and stops at the end of it, never over "Fontes de dados". */}
          <aside className="lg:col-span-3 xl:col-span-1 xl:self-stretch" data-upload-import-rail>
            <div className="xl:sticky xl:top-24">
              <UploadImportHub focus={importFocus} offer={offer} />
            </div>
          </aside>

          {/* lg:col-span-3 is kept as it was (it is what sizes the cards between 1024 and 1279 px
              today); from 1280 px the explicit two-column grid takes over. */}
          <div className="lg:col-span-3 xl:col-span-2">
            <ChartCard
              title={t("sources.title")}
              subtitle={t("sources.subtitle")}
              icon="shield"
              showDemoTag={false}
            >
              {/* VGL 5.2 (14): one visual board — four equal source columns, each with the
                  player's identity state for that source. Connecting and the Gamers Club link
                  live in Perfil. */}
              <DataSourcesBoard />
            </ChartCard>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
