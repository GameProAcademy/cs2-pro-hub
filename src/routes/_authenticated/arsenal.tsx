import { createFileRoute } from "@tanstack/react-router";

import { RealArsenalPage } from "@/components/arsenal/ArsenalPage";

export const Route = createFileRoute("/_authenticated/arsenal")({
  head: () => ({
    meta: [
      { title: "Arsenal — CS2 PRO INSIGHTS" },
      {
        name: "description",
        content: "Suas armas no CS2: abates, dano, disparos, eficiência e o que mais mata você.",
      },
    ],
  }),
  component: RealArsenalPage,
});
