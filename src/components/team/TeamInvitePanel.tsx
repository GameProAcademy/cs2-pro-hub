/**
 * CS2 PRO TIMES — T2 invite panel (owner and members with the `invite` permission).
 * Three ways to invite: public id (registered players, in-app), e-mail, and a link to share on
 * WhatsApp or anywhere. A generated link is shown once; only its hash exists on the server.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, Mail, MessageCircle, Search, UserPlus } from "lucide-react";
import { useState } from "react";

import { useI18n, useT, type TranslationKey } from "@/i18n";
import type { TeamErrorCode } from "@/lib/team/teamCore";
import {
  createInviteLink,
  inviteByEmail,
  inviteByPublicId,
  listTeamInvites,
  lookupPlayerByPublicId,
  revokeInvite,
} from "@/lib/team/teamInvites.functions";
import { cn } from "@/lib/utils";

const field =
  "h-10 w-full rounded-md border border-border bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50";
const primaryBtn =
  "inline-flex min-h-10 items-center gap-2 rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-50";

type Method = "id" | "email" | "link";

export function TeamInvitePanel({
  teamId,
  dedicatedCoachOpen,
}: {
  teamId: string;
  dedicatedCoachOpen: boolean;
}) {
  const t = useT();
  const { locale } = useI18n();
  const qc = useQueryClient();
  const key = ["team", "invites", teamId] as const;
  const [method, setMethod] = useState<Method>("id");
  const [role, setRole] = useState<"player" | "coach">("player");
  const [publicId, setPublicId] = useState("");
  const [found, setFound] = useState<string | null | undefined>(undefined);
  const [email, setEmail] = useState("");
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<TeamErrorCode | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const invites = useQuery({ queryKey: key, queryFn: () => listTeamInvites({ data: { teamId } }) });

  const onResult = (res: { ok: boolean; error?: TeamErrorCode }, message: string) => {
    if (!res.ok) {
      setError(res.error ?? "TEAM_UNKNOWN");
      setDone(null);
      return;
    }
    setError(null);
    setDone(message);
    void qc.invalidateQueries({ queryKey: key });
  };
  const lookup = useMutation({
    mutationFn: () => lookupPlayerByPublicId({ data: { publicId: publicId.trim() } }),
    onSuccess: (r) => setFound(r?.nickname ?? null),
  });
  const sendId = useMutation({
    mutationFn: () => inviteByPublicId({ data: { teamId, publicId: publicId.trim(), role } }),
    onSuccess: (r) => onResult(r, t("team.inv.sentId")),
  });
  const sendEmail = useMutation({
    mutationFn: () =>
      inviteByEmail({
        data: {
          teamId,
          email: email.trim(),
          role,
          locale: locale as "pt-BR" | "pt-PT" | "en" | "es" | "fr",
        },
      }),
    onSuccess: (r) => {
      onResult(r, t("team.inv.sentEmail"));
      if (r.ok) setEmail("");
    },
  });
  const makeLink = useMutation({
    mutationFn: () => createInviteLink({ data: { teamId, role } }),
    onSuccess: (r) => {
      onResult(r, t("team.inv.linkReady"));
      setLink(r.ok ? r.data.url : null);
      setCopied(false);
    },
  });
  const revoke = useMutation({
    mutationFn: (inviteId: string) => revokeInvite({ data: { inviteId } }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: key }),
  });

  const tab = (m: Method, icon: typeof Mail, label: TranslationKey) => {
    const Icon = icon;
    return (
      <button
        type="button"
        role="tab"
        aria-selected={method === m}
        onClick={() => {
          setMethod(m);
          setError(null);
          setDone(null);
        }}
        className={cn(
          "inline-flex min-h-10 items-center gap-2 rounded-md border px-3 text-sm font-semibold",
          method === m
            ? "border-primary bg-primary/10 text-foreground"
            : "border-border text-muted-foreground",
        )}
        data-invite-method={m}
      >
        <Icon className="size-4" aria-hidden />
        {t(label)}
      </button>
    );
  };
  const waText = link ? `${t("team.inv.waMessage")} ${link}` : "";
  return (
    <section
      className="space-y-4 rounded-xl border border-border bg-card p-5"
      data-team-invite-panel
    >
      <h2 className="flex items-center gap-2 font-display text-lg font-semibold uppercase tracking-wide text-foreground">
        <UserPlus className="size-5 text-primary" aria-hidden />
        {t("team.inv.title")}
      </h2>
      <div role="tablist" className="flex flex-wrap gap-2">
        {tab("id", Search, "team.inv.byId")}
        {tab("email", Mail, "team.inv.byEmail")}
        {tab("link", MessageCircle, "team.inv.byLink")}
      </div>
      <fieldset className="flex flex-wrap gap-3 text-sm">
        <legend className="sr-only">{t("team.inv.role")}</legend>
        {(["player", "coach"] as const).map((r) => (
          <label key={r} className="flex min-h-9 items-center gap-2">
            <input
              type="radio"
              name="invite-role"
              checked={role === r}
              disabled={r === "coach" && !dedicatedCoachOpen}
              onChange={() => setRole(r)}
            />
            <span className={cn(r === "coach" && !dedicatedCoachOpen && "text-muted-foreground")}>
              {t(r === "coach" ? "team.inv.asCoach" : "team.inv.asPlayer")}
            </span>
          </label>
        ))}
      </fieldset>
      {method === "id" ? (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <input
              className={cn(field, "max-w-[12rem] uppercase tracking-widest")}
              value={publicId}
              maxLength={6}
              placeholder="ABC123"
              aria-label={t("team.inv.publicId")}
              onChange={(e) => {
                setPublicId(e.target.value.replace(/[^A-Za-z0-9]/g, ""));
                setFound(undefined);
              }}
              data-invite-public-id
            />
            <button
              type="button"
              className="inline-flex min-h-10 items-center rounded-md border border-border px-3 text-sm font-semibold"
              disabled={publicId.length !== 6 || lookup.isPending}
              onClick={() => lookup.mutate()}
            >
              {t("team.inv.find")}
            </button>
          </div>
          {found === null ? (
            <p className="text-sm text-muted-foreground">{t("team.inv.notFound")}</p>
          ) : null}
          {found ? (
            <div className="flex flex-wrap items-center gap-3 rounded-lg border border-border p-3">
              <span className="font-semibold text-foreground">{found}</span>
              <button
                type="button"
                className={primaryBtn}
                disabled={sendId.isPending}
                onClick={() => sendId.mutate()}
                data-invite-send-id
              >
                {t("team.inv.send")}
              </button>
            </div>
          ) : null}
          <p className="text-xs text-muted-foreground">{t("team.inv.idHint")}</p>
        </div>
      ) : method === "email" ? (
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            sendEmail.mutate();
          }}
        >
          <input
            type="email"
            className={cn(field, "max-w-sm")}
            value={email}
            maxLength={254}
            placeholder="nome@email.com"
            aria-label={t("team.inv.email")}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
          <button type="submit" className={primaryBtn} disabled={sendEmail.isPending}>
            <Mail className="size-4" aria-hidden />
            {t("team.inv.send")}
          </button>
          <p className="basis-full text-xs text-muted-foreground">{t("team.inv.emailHint")}</p>
        </form>
      ) : (
        <div className="space-y-3">
          <button
            type="button"
            className={primaryBtn}
            disabled={makeLink.isPending}
            onClick={() => makeLink.mutate()}
            data-invite-make-link
          >
            {t("team.inv.makeLink")}
          </button>
          {link ? (
            <div className="space-y-2 rounded-lg border border-border p-3">
              <p className="break-all font-mono text-sm text-foreground" data-invite-link>
                {link}
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className="inline-flex min-h-9 items-center gap-2 rounded-md border border-border px-3 text-sm"
                  onClick={() => {
                    void navigator.clipboard?.writeText(link).then(() => setCopied(true));
                  }}
                >
                  <Copy className="size-4" aria-hidden />
                  {copied ? t("team.inv.copied") : t("team.inv.copy")}
                </button>
                <a
                  className="inline-flex min-h-9 items-center gap-2 rounded-md border border-border px-3 text-sm"
                  href={`https://wa.me/?text=${encodeURIComponent(waText)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-invite-whatsapp
                >
                  <MessageCircle className="size-4" aria-hidden />
                  WhatsApp
                </a>
              </div>
              <p className="text-xs text-muted-foreground">{t("team.inv.linkOnce")}</p>
            </div>
          ) : null}
        </div>
      )}
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {t(`team.err.${error}` as TranslationKey)}
        </p>
      ) : null}
      {done ? (
        <p role="status" className="text-sm text-primary">
          {done}
        </p>
      ) : null}
      <div>
        <h3 className="mb-2 text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
          {t("team.inv.list")}
        </h3>
        {invites.data?.ok && invites.data.data.length ? (
          <ul className="divide-y divide-border rounded-lg border border-border">
            {invites.data.data.map((i) => (
              <li
                key={i.id}
                className="flex flex-wrap items-center gap-3 p-3 text-sm"
                data-invite-row={i.status}
              >
                <span className="min-w-0 flex-1 truncate text-foreground">
                  {i.targetNickname ?? t(`team.inv.channel.${i.channel}` as TranslationKey)} ·{" "}
                  {t(i.role === "coach" ? "team.inv.asCoach" : "team.inv.asPlayer")}
                </span>
                <span className="text-muted-foreground">
                  {t(`team.inv.status.${i.status}` as TranslationKey)}
                </span>
                {i.status === "pending" ? (
                  <button
                    type="button"
                    className="min-h-9 px-2 text-destructive hover:underline"
                    onClick={() => revoke.mutate(i.id)}
                  >
                    {t("team.inv.revoke")}
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">{t("team.inv.none")}</p>
        )}
      </div>
    </section>
  );
}
