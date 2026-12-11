import { createFileRoute } from "@tanstack/react-router";

import { PlayerInitialization } from "@/components/onboarding/PlayerInitialization";

/** ONBOARDING 1.0 — CS2 PRO Player Initialization (the gate sends new accounts here). */
export const Route = createFileRoute("/_authenticated/setup")({
  head: () => ({ meta: [{ title: "Player Initialization — CS2 PRO INSIGHTS" }] }),
  component: PlayerInitialization,
});
