/**
 * Missão 3 (Frente 2) — account lifecycle tools on Admin → Usuário → Visão geral:
 *  - why the account is inactive (administrator, 30-day inactivity, ban);
 *  - creation IP and last-access IP (Perfil da conta): fetched only on demand, every view
 *    audited server-side;
 *  - ban (e-mail, IP with expiry ≤ 30 days, or both), reason mandatory;
 *  - permanent deletion (inactive accounts only): impact first, typed e-mail confirmation,
 *    reason, asynchronous idempotent job.
 * Also: the "Usuários excluídos" and "Banimentos" lists for the users page.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ban, Globe, Loader2, ShieldOff, Trash2 } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { useI18n, useT, type TranslationKey } from "@/i18n";
import {
  adminAccountDeletionImpact,
  adminBanAccount,
  adminGetAccountLifecycle,
  adminGetAccountNetwork,
  adminListBans,
  adminListDeletedAccounts,
  adminRequestAccountDeletion,
  adminRevokeBan,
  type AccountNetwork,
} from "@/lib/account/accountAdmin.functions";
import { cn } from "@/lib/utils";

const tk = (k: string) => k as TranslationKey;
const field =
  "h-10 w-full rounded-md border border-border bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50";

function errorText(t: (k: TranslationKey) => string, e: unknown): string {
  const m = e instanceof Error ? e.message : "";
  const blocked = m.match(/ADMIN_DELETION_BLOCKED:([A-Z_,]+)/)?.[1];
  if (blocked)
    return `${t(tk("m3.admin.delete.blocked"))} ${blocked
      .split(",")
      .map((b) => t(tk(`m3.admin.delete.blocker.${b}`)))
      .join("; ")}`;
  return t("admin.error.generic");
}

export function AccountLifecyclePanel({
  userId,
  status,
  isSelf,
}: {
  userId: string;
  status: "active" | "inactive";
  isSelf: boolean;
}) {
  const t = useT();
  const { intlTag } = useI18n();
  const qc = useQueryClient();
  const fmt = (iso: string | null | undefined) =>
    iso
      ? new Intl.DateTimeFormat(intlTag, { dateStyle: "short", timeStyle: "short" }).format(
          new Date(iso),
        )
      : "—";
  const lifecycle = useQuery({
    queryKey: ["admin", "user", userId, "lifecycle"],
    queryFn: () => adminGetAccountLifecycle({ data: { userId } }),
  });
  const [network, setNetwork] = useState<AccountNetwork | null>(null);
  const showNetwork = useMutation({
    mutationFn: () => adminGetAccountNetwork({ data: { userId } }),
    onSuccess: setNetwork,
  });

  const [banKind, setBanKind] = useState<"email" | "ip" | "combined">("combined");
  const [banReason, setBanReason] = useState("");
  const [banDays, setBanDays] = useState(0);
  const ban = useMutation({
    mutationFn: () =>
      adminBanAccount({
        data: {
          userId,
          kind: banKind,
          reason: banReason,
          days: banKind === "ip" ? Math.min(Math.max(banDays, 1), 30) : banDays,
        },
      }),
    onSuccess: () => {
      setBanReason("");
      void qc.invalidateQueries({ queryKey: ["admin"] });
    },
  });

  const impact = useQuery({
    queryKey: ["admin", "user", userId, "deletion-impact"],
    queryFn: () => adminAccountDeletionImpact({ data: { userId } }),
    enabled: status === "inactive" && !isSelf,
  });
  const [confirmEmail, setConfirmEmail] = useState("");
  const [delReason, setDelReason] = useState("");
  const del = useMutation({
    mutationFn: () =>
      adminRequestAccountDeletion({ data: { userId, confirmEmail, reason: delReason } }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["admin"] }),
  });

  const l = lifecycle.data;
  const im = impact.data;
  return (
    <section className="space-y-4 rounded-lg border border-border p-4" data-account-lifecycle>
      <h3 className="font-mono text-xs uppercase tracking-[0.16em] text-muted-foreground">
        {t(tk("m3.admin.lifecycle.title"))}
      </h3>
      {status === "inactive" && l?.reason ? (
        <p className="text-sm text-foreground" data-lifecycle-reason={l.reason}>
          {t(tk(`m3.admin.reason.${l.reason}`))} · {fmt(l.deactivatedAt)}
        </p>
      ) : null}

      {/* Network (IP) */}
      <div className="space-y-2" data-account-network>
        <p className="flex items-center gap-2 text-sm font-semibold text-foreground">
          <Globe className="size-4 text-primary" aria-hidden />
          {t(tk("m3.admin.network.title"))}
        </p>
        {network ? (
          <dl className="grid gap-2 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs text-muted-foreground">{t(tk("m3.admin.network.created"))}</dt>
              <dd className="font-mono">
                {network.createdIp ?? "—"} · {fmt(network.createdIpAt)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">{t(tk("m3.admin.network.last"))}</dt>
              <dd className="font-mono">
                {network.lastIp ?? "—"} · {fmt(network.lastIpAt)}
              </dd>
            </div>
          </dl>
        ) : (
          <Button
            size="sm"
            variant="outline"
            disabled={showNetwork.isPending}
            onClick={() => showNetwork.mutate()}
          >
            {t(tk("m3.admin.network.show"))}
          </Button>
        )}
        <p className="text-xs text-muted-foreground">{t(tk("m3.admin.network.note"))}</p>
      </div>

      {/* Ban */}
      {!isSelf ? (
        <div className="space-y-2 border-t border-border pt-3" data-account-ban>
          <p className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <Ban className="size-4 text-destructive" aria-hidden />
            {t(tk("m3.admin.ban.title"))}
          </p>
          <div className="flex flex-wrap gap-2" role="radiogroup">
            {(["combined", "email", "ip"] as const).map((k) => (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={banKind === k}
                onClick={() => setBanKind(k)}
                className={cn(
                  "min-h-9 rounded-md border px-3 text-sm",
                  banKind === k
                    ? "border-destructive bg-destructive/10 text-foreground"
                    : "border-border text-muted-foreground",
                )}
              >
                {t(tk(`m3.admin.ban.kind.${k}`))}
              </button>
            ))}
          </div>
          <div className="grid gap-2 sm:grid-cols-[1fr_10rem]">
            <input
              className={field}
              value={banReason}
              maxLength={500}
              placeholder={t(tk("m3.admin.ban.reason"))}
              aria-label={t(tk("m3.admin.ban.reason"))}
              onChange={(e) => setBanReason(e.target.value)}
            />
            <input
              type="number"
              min={0}
              max={banKind === "ip" ? 30 : 3650}
              className={field}
              value={banDays}
              aria-label={t(tk("m3.admin.ban.days"))}
              title={t(tk("m3.admin.ban.days"))}
              onChange={(e) => setBanDays(Math.max(0, Number(e.target.value) || 0))}
            />
          </div>
          <Button
            size="sm"
            variant="destructive"
            disabled={banReason.trim().length < 3 || ban.isPending}
            onClick={() => ban.mutate()}
            data-ban-submit
          >
            {t(tk("m3.admin.ban.confirm"))}
          </Button>
          {ban.isSuccess ? (
            <p role="status" className="text-sm text-success">
              {t(tk("m3.admin.ban.done"))}
            </p>
          ) : null}
          {ban.isError ? (
            <p role="alert" className="text-sm text-destructive">
              {errorText(t, ban.error)}
            </p>
          ) : null}
        </div>
      ) : null}

      {/* Permanent deletion */}
      {!isSelf ? (
        <div className="space-y-2 border-t border-border pt-3" data-account-delete>
          <p className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <Trash2 className="size-4 text-destructive" aria-hidden />
            {t(tk("m3.admin.delete.title"))}
          </p>
          {status !== "inactive" ? (
            <p className="text-sm text-muted-foreground">{t(tk("m3.admin.delete.onlyInactive"))}</p>
          ) : !im ? (
            <Loader2
              className="size-4 animate-spin text-muted-foreground motion-reduce:animate-none"
              aria-hidden
            />
          ) : (
            <>
              <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-5" data-deletion-impact>
                {(
                  [
                    ["uploads", im.uploads],
                    ["matches", im.matches],
                    ["shared", im.sharedMatchesPreserved],
                    ["conversations", im.coachConversations],
                    ["teams", im.teamMemberships],
                  ] as const
                ).map(([k, v]) => (
                  <div key={k} className="rounded-md border border-border p-2">
                    <dt className="text-xs text-muted-foreground">
                      {t(tk(`m3.admin.delete.${k}`))}
                    </dt>
                    <dd className="font-mono text-lg">{v}</dd>
                  </div>
                ))}
              </dl>
              <p className="text-sm text-muted-foreground" data-deletion-mode={im.mode}>
                {t(tk(`m3.admin.delete.mode.${im.mode}`))}
              </p>
              {im.blockers.length ? (
                <p role="alert" className="text-sm text-destructive">
                  {t(tk("m3.admin.delete.blocked"))}{" "}
                  {im.blockers.map((b) => t(tk(`m3.admin.delete.blocker.${b}`))).join("; ")}
                </p>
              ) : (
                <div className="space-y-2">
                  <input
                    className={field}
                    value={delReason}
                    maxLength={500}
                    placeholder={t(tk("m3.admin.delete.reason"))}
                    aria-label={t(tk("m3.admin.delete.reason"))}
                    onChange={(e) => setDelReason(e.target.value)}
                  />
                  <input
                    className={field}
                    value={confirmEmail}
                    autoComplete="off"
                    placeholder={t(tk("m3.admin.delete.confirmLabel"))}
                    aria-label={t(tk("m3.admin.delete.confirmLabel"))}
                    onChange={(e) => setConfirmEmail(e.target.value)}
                    data-delete-confirm
                  />
                  <Button
                    size="sm"
                    variant="destructive"
                    disabled={
                      delReason.trim().length < 3 ||
                      confirmEmail.trim().length < 3 ||
                      del.isPending ||
                      del.isSuccess
                    }
                    onClick={() => del.mutate()}
                    data-delete-submit
                  >
                    {del.isPending ? (
                      <Loader2
                        className="mr-2 size-4 animate-spin motion-reduce:animate-none"
                        aria-hidden
                      />
                    ) : null}
                    {t(tk("m3.admin.delete.submit"))}
                  </Button>
                  {del.isSuccess ? (
                    <p role="status" className="text-sm text-success">
                      {del.data.state === "done"
                        ? t(tk("m3.admin.delete.done"))
                        : t(tk("m3.admin.delete.started"))}
                    </p>
                  ) : null}
                  {del.isError ? (
                    <p role="alert" className="text-sm text-destructive">
                      {errorText(t, del.error)}
                    </p>
                  ) : null}
                </div>
              )}
            </>
          )}
        </div>
      ) : null}
    </section>
  );
}

export function DeletedAccountsList() {
  const t = useT();
  const { intlTag } = useI18n();
  const q = useQuery({
    queryKey: ["admin", "deleted-accounts"],
    queryFn: () => adminListDeletedAccounts(),
  });
  const fmt = (iso: string) =>
    new Intl.DateTimeFormat(intlTag, { dateStyle: "short", timeStyle: "short" }).format(
      new Date(iso),
    );
  const d = q.data;
  return (
    <section className="surface-panel rounded-xl border border-border p-4" data-deleted-accounts>
      <h2 className="font-display text-sm font-semibold uppercase tracking-wide">
        {t(tk("m3.admin.deleted.title"))}
      </h2>
      {d?.jobs.length ? (
        <p className="mt-2 text-sm text-warning">
          {t(tk("m3.admin.deleted.pending"))}:{" "}
          {d.jobs.map((j) => `${j.state}${j.error ? ` (${j.error})` : ""}`).join(", ")}
        </p>
      ) : null}
      {!d ? (
        <div className="mt-3 h-10 animate-pulse rounded bg-muted/30" />
      ) : d.deleted.length === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">{t(tk("m3.admin.deleted.empty"))}</p>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-muted-foreground">
                <th className="py-1 pr-3">{t(tk("m3.admin.deleted.ref"))}</th>
                <th className="py-1 pr-3">{t(tk("m3.admin.deleted.mode"))}</th>
                <th className="py-1 pr-3">{t(tk("m3.admin.deleted.reason"))}</th>
                <th className="py-1">{t(tk("m3.admin.deleted.when"))}</th>
              </tr>
            </thead>
            <tbody>
              {d.deleted.map((x) => (
                <tr key={x.ref + x.deletedAt} className="border-t border-border">
                  <td className="py-1.5 pr-3 font-mono">{x.ref}</td>
                  <td className="py-1.5 pr-3">{x.mode}</td>
                  <td className="py-1.5 pr-3">{x.reason}</td>
                  <td className="py-1.5">{fmt(x.deletedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export function BansList() {
  const t = useT();
  const { intlTag } = useI18n();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["admin", "bans"], queryFn: () => adminListBans() });
  const [reason, setReason] = useState("");
  const revoke = useMutation({
    mutationFn: (banId: string) => adminRevokeBan({ data: { banId, reason } }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["admin", "bans"] }),
  });
  const fmt = (iso: string | null) =>
    iso ? new Intl.DateTimeFormat(intlTag, { dateStyle: "short" }).format(new Date(iso)) : "∞";
  const rows = q.data ?? [];
  return (
    <section className="surface-panel rounded-xl border border-border p-4" data-bans>
      <h2 className="flex items-center gap-2 font-display text-sm font-semibold uppercase tracking-wide">
        <ShieldOff className="size-4 text-destructive" aria-hidden />
        {t(tk("m3.admin.bans.title"))}
      </h2>
      {rows.length === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">{t(tk("m3.admin.bans.empty"))}</p>
      ) : (
        <>
          <input
            className={cn(field, "mt-3")}
            value={reason}
            maxLength={500}
            placeholder={t(tk("m3.admin.ban.reason"))}
            aria-label={t(tk("m3.admin.ban.reason"))}
            onChange={(e) => setReason(e.target.value)}
          />
          <ul className="mt-3 space-y-2">
            {rows.map((b) => (
              <li
                key={b.id}
                className="flex flex-wrap items-center gap-2 rounded-md border border-border p-2 text-sm"
                data-ban={b.kind}
              >
                <span
                  className={cn(
                    "rounded px-2 py-0.5 text-xs font-semibold",
                    b.active
                      ? "bg-destructive/15 text-destructive"
                      : "bg-muted text-muted-foreground",
                  )}
                >
                  {b.active ? t(tk("m3.admin.bans.active")) : t(tk("m3.admin.bans.inactive"))}
                </span>
                <span className="font-mono text-xs">{t(tk(`m3.admin.ban.kind.${b.kind}`))}</span>
                <span className="text-muted-foreground">{b.sourceNickname ?? "—"}</span>
                <span className="min-w-0 flex-1 truncate">{b.reason}</span>
                <span className="font-mono text-xs text-muted-foreground">
                  {fmt(b.createdAt)} → {fmt(b.expiresAt)}
                </span>
                {b.active ? (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={reason.trim().length < 3 || revoke.isPending}
                    onClick={() => revoke.mutate(b.id)}
                  >
                    {t(tk("m3.admin.bans.revoke"))}
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
