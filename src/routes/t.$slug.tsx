import { createFileRoute } from "@tanstack/react-router";

import { PublicTeamShell } from "@/components/team/PublicTeamShell";
import { PublicTeamView } from "@/components/team/PublicTeamView";

/** CS2 PRO TIMES — public team profile (no login required; whitelist only). */
export const Route = createFileRoute("/t/$slug")({
  head: () => ({ meta: [{ title: "Time — CS2 INSIGHTS" }] }),
  component: PublicTeamRoute,
});

function PublicTeamRoute() {
  const { slug } = Route.useParams();
  return (
    <PublicTeamShell>
      <PublicTeamView slug={slug} />
    </PublicTeamShell>
  );
}
