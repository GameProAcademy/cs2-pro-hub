import { createFileRoute } from "@tanstack/react-router";

import { LegalPage } from "@/components/legal/LegalPage";

/** Missão 3 (F8): public terms page, five languages (src/lib/legal/legalContent.ts). */
export const Route = createFileRoute("/terms")({
  head: () => ({ meta: [{ title: "Termos de Uso — CS2 INSIGHTS" }] }),
  component: () => <LegalPage doc="terms" />,
});
