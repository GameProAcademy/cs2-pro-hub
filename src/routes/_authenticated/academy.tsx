import { createFileRoute, redirect } from "@tanstack/react-router";

/** Mission 2: "Academia guiada" became "Tutorial e Suporte" (/support). Old links keep working. */
export const Route = createFileRoute("/_authenticated/academy")({
  beforeLoad: () => {
    throw redirect({ to: "/support", replace: true });
  },
});
