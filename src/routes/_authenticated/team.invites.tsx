import { createFileRoute, redirect } from "@tanstack/react-router";

/**
 * 21/12/2026: the invites received moved to /teams, tab "Candidaturas e Convites" (next to the
 * player's applications). This path stays only as a redirect, so old links and notifications
 * still land in the right place.
 */
export const Route = createFileRoute("/_authenticated/team/invites")({
  beforeLoad: () => {
    throw redirect({ to: "/teams", search: { tab: "applications" }, replace: true });
  },
});
