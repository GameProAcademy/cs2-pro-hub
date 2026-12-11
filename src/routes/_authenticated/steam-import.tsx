import { createFileRoute } from "@tanstack/react-router";

import { PageHeader } from "@/components/common/PageHeader";
import { SteamAutoImport } from "@/components/integrations/SteamAutoImport";
import { AppShell } from "@/components/layout/AppShell";
import { useT } from "@/i18n";

export const Route = createFileRoute("/_authenticated/steam-import")({
  head: () => ({
    meta: [
      { title: "Importar partidas da Steam — CS2 PRO INSIGHTS" },
      {
        name: "description",
        content: "Conecte o histórico de partidas da Steam e importe suas demos de matchmaking.",
      },
    ],
  }),
  component: SteamImportPage,
});

function SteamImportPage() {
  const t = useT();
  return (
    <AppShell>
      <div className="space-y-8">
        <PageHeader
          eyebrow={t("steamimp.eyebrow")}
          title={t("steamimp.title")}
          description={t("steamimp.description")}
        />
        <SteamAutoImport />
      </div>
    </AppShell>
  );
}
