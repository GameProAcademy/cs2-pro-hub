/** CS2 PRO TIMES — invites addressed to the signed-in player (public id channel): accept or decline. */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";

import { TeamConsent } from "@/components/team/TeamConsent";
import { useT, type TranslationKey } from "@/i18n";
import { TEAM_CONSENT_VERSION, type TeamErrorCode } from "@/lib/team/teamCore";
import {
  acceptInvite,
  declineInvite,
  listMyInvites,
  type MyInviteRow,
} from "@/lib/team/teamInvites.functions";

export const MY_INVITES_KEY = ["team", "my-invites"] as const;

function InviteCard({ invite }: { invite: MyInviteRow }) {
  const t = useT();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState<TeamErrorCode | null>(null);
  const accept = useMutation({
    mutationFn: () =>
      acceptInvite({ data: { inviteId: invite.id, consentVersion: TEAM_CONSENT_VERSION } }),
    onSuccess: (r) => {
      if (!r.ok) return setError(r.error);
      void qc.invalidateQueries({ queryKey: ["team"] });
      void navigate({ to: "/team" });
    },
  });
  const decline = useMutation({
    mutationFn: () => declineInvite({ data: { inviteId: invite.id } }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: MY_INVITES_KEY }),
  });
  return (
    <li className="space-y-3 rounded-xl border border-border bg-card p-5" data-my-invite>
      <p className="font-display text-xl font-bold uppercase tracking-wide text-foreground">
        {invite.teamName}
        {invite.teamTag ? (
          <span className="ml-2 text-muted-foreground">[{invite.teamTag}]</span>
        ) : null}
      </p>
      <p className="text-sm text-muted-foreground">
        {t(invite.role === "coach" ? "team.inv.asCoach" : "team.inv.asPlayer")} ·{" "}
        {t("team.inv.expires")} {new Date(invite.expiresAt).toLocaleDateString()}
      </p>
      <TeamConsent checked={consent} onChange={setConsent} />
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {t(`team.err.${error}` as TranslationKey)}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={!consent || accept.isPending}
          onClick={() => accept.mutate()}
          className="min-h-10 rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-50"
          data-invite-accept
        >
          {t("team.inv.accept")}
        </button>
        <button
          type="button"
          disabled={decline.isPending}
          onClick={() => decline.mutate()}
          className="min-h-10 rounded-md border border-border px-4 text-sm font-semibold text-foreground"
        >
          {t("team.inv.decline")}
        </button>
      </div>
    </li>
  );
}

export function MyTeamInvites() {
  const t = useT();
  const q = useQuery({ queryKey: MY_INVITES_KEY, queryFn: () => listMyInvites() });
  if (q.isLoading)
    return <div className="h-32 animate-pulse rounded-xl border border-border bg-card" />;
  const rows = q.data ?? [];
  if (!rows.length)
    return <p className="text-sm text-muted-foreground">{t("team.inv.noneForMe")}</p>;
  return (
    <ul className="space-y-4">
      {rows.map((i) => (
        <InviteCard key={i.id} invite={i} />
      ))}
    </ul>
  );
}
