import { createFileRoute } from "@tanstack/react-router";

import { LegalPage } from "@/components/legal/LegalPage";

/** Missão 3 (F8): public privacy page, five languages (src/lib/legal/legalContent.ts). */
export const Route = createFileRoute("/privacy")({
  head: () => ({ meta: [{ title: "Política de Privacidade — CS2 INSIGHTS" }] }),
  component: () => <LegalPage doc="privacy" />,
});
