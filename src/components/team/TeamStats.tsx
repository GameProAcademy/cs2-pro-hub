/**
 * CS2 PRO TIMES — team statistics (T8): overview, players (official metrics + individual CS2 INSIGHTS
 * Score unchanged), MVP per match (`cs2.team-match-mvp.v1`), evolution, lineups and pairs
 * (observed association, with sample). No team score.
 */
import { useQuery } from "@tanstack/react-query";
import { Crown } from "lucide-react";

import { useI18n, useT, type TranslationKey } from "@/i18n";
import { getTeamStats } from "@/lib/team/teamAnalytics.functions";
import { cn } from "@/lib/utils";

const card = "rounded-xl border border-border bg-card p-4";
const f1 = (v: number | null, d = 1) => (v === null ? "—" : v.toFixed(d));

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-border/70 p-3">
      <div className="text-xs uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className="font-display text-2xl font-bold text-foreground">{value}</div>
    </div>
  );
}

export function TeamStats({ teamId }: { teamId: string }) {
  const t = useT();
  const { intlTag } = useI18n();
  const q = useQuery({
    queryKey: ["team", "stats", teamId],
    queryFn: () => getTeamStats({ data: { teamId } }),
  });
  if (q.isLoading)
    return <div className="h-64 animate-pulse rounded-xl border border-border bg-card" />;
  if (!q.data?.ok)
    return (
      <p role="alert" className="text-sm text-destructive">
        {t(`team.err.${q.data?.ok === false ? q.data.error : "TEAM_UNKNOWN"}` as TranslationKey)}
      </p>
    );
  const s = q.data.data;
  if (!s.overview.matches)
    return (
      <div className={cn(card, "text-center")} data-team-stats="empty">
        <h2 className="font-display text-lg font-bold text-foreground">{t("team.stats.empty")}</h2>
        <p className="mt-2 text-sm text-muted-foreground">{t("team.stats.emptyBody")}</p>
      </div>
    );
  const o = s.overview;
  const reason = (c: string, v: number) =>
    `${t(`team.mvp.c.${c}` as TranslationKey)} ${Number.isInteger(v) ? v : v.toFixed(c === "rating" ? 2 : 1)}`;
  return (
    <div className="space-y-6" data-team-stats>
      <section className="space-y-3" data-stats-overview>
        <h2 className="font-display text-lg font-bold text-foreground">
          {t("team.stats.overview")}
        </h2>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Stat label={t("team.stats.matches")} value={String(o.matches)} />
          <Stat
            label={t("team.stats.record")}
            value={`${o.wins}-${o.losses}${o.draws ? `-${o.draws}` : ""}`}
          />
          <Stat
            label={t("team.stats.winRate")}
            value={o.winRate === null ? "—" : `${o.winRate}%`}
          />
          <Stat label={t("team.stats.rounds")} value={`${o.roundsWon}-${o.roundsLost}`} />
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted-foreground">{t("team.stats.form")}</span>
          {o.recentForm.map((r, i) => (
            <span
              key={i}
              className={cn(
                "inline-flex size-7 items-center justify-center rounded border text-xs font-bold",
                r === "W" && "border-primary text-primary",
                r === "L" && "border-destructive text-destructive",
                (r === "D" || r === null) && "border-border text-muted-foreground",
              )}
            >
              {r ?? "?"}
            </span>
          ))}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[360px] text-sm">
            <thead>
              <tr className="text-left text-xs uppercase text-muted-foreground">
                <th className="p-2">{t("team.stats.map")}</th>
                <th className="p-2">{t("team.stats.matches")}</th>
                <th className="p-2">{t("team.stats.winRate")}</th>
              </tr>
            </thead>
            <tbody>
              {o.maps.map((m) => (
                <tr key={m.map} className="border-t border-border/60">
                  <td className="p-2 font-semibold uppercase text-foreground">
                    {m.map}
                    {m.map === o.bestMap
                      ? ` · ${t("team.stats.best")}`
                      : m.map === o.worstMap
                        ? ` · ${t("team.stats.worst")}`
                        : ""}
                  </td>
                  <td className="p-2 text-foreground">{m.matches}</td>
                  <td className="p-2 text-foreground">
                    {m.winRate === null ? "—" : `${m.winRate}%`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-muted-foreground">{t("team.stats.mapRule")}</p>
      </section>

      <section className="space-y-3" data-stats-players>
        <h2 className="font-display text-lg font-bold text-foreground">
          {t("team.stats.players")}
        </h2>
        <div className="overflow-x-auto rounded-xl border border-border">
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr className="text-left text-xs uppercase text-muted-foreground">
                {[
                  "nick",
                  "proScore",
                  "matches",
                  "mvps",
                  "rating",
                  "adr",
                  "kast",
                  "hs",
                  "opening",
                  "trades",
                  "clutches",
                  "utility",
                  "flashes",
                ].map((k) => (
                  <th key={k} className="p-2" scope="col">
                    {k === "proScore"
                      ? "CS2 PRO Score"
                      : t(`team.stats.col.${k}` as TranslationKey)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {s.players.map((p) => (
                <tr
                  key={p.memberId}
                  className={cn("border-t border-border/60", !p.current && "opacity-60")}
                >
                  <th scope="row" className="p-2 text-left font-semibold text-foreground">
                    {p.nickname}
                    {!p.current ? (
                      <span className="ml-1 text-xs text-muted-foreground">
                        ({t("team.stats.former")})
                      </span>
                    ) : null}
                  </th>
                  <td className="p-2">{f1(p.proScore)}</td>
                  <td className="p-2">
                    {p.matches}
                    {p.withMetrics < p.matches ? (
                      <span className="text-xs text-muted-foreground"> ({p.withMetrics})</span>
                    ) : null}
                  </td>
                  <td className="p-2">{p.mvps}</td>
                  <td className="p-2">{f1(p.rating, 2)}</td>
                  <td className="p-2">{f1(p.adr)}</td>
                  <td className="p-2">{f1(p.kast)}</td>
                  <td className="p-2">{f1(p.hsPercent)}</td>
                  <td className="p-2">{f1(p.openingNet)}</td>
                  <td className="p-2">{f1(p.tradeKills)}</td>
                  <td className="p-2">{f1(p.clutchWins)}</td>
                  <td className="p-2">{f1(p.utilityDamage, 0)}</td>
                  <td className="p-2">{f1(p.flashAssists)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-muted-foreground">{t("team.stats.playersNote")}</p>
      </section>

      <section className="space-y-3" data-stats-mvp>
        <h2 className="font-display text-lg font-bold text-foreground">
          {t("team.stats.mvpTitle")}
        </h2>
        <ul className="space-y-2">
          {s.matches.map((m) => (
            <li key={m.id} className={cn(card, "flex flex-wrap items-center gap-3")}>
              <span className="font-semibold uppercase text-foreground">
                {(m.map ?? "—").replace(/^de_/, "")}
              </span>
              <span className="text-sm text-muted-foreground">
                {m.playedAt ? new Date(m.playedAt).toLocaleDateString(intlTag) : "—"}
              </span>
              <span className="text-sm font-bold text-foreground">
                {m.roundsWon !== null
                  ? `${m.roundsWon}–${m.roundsLost}`
                  : t("team.matches.noScore")}
              </span>
              {m.mvp ? (
                <span
                  className="inline-flex items-center gap-1 rounded-full border border-primary/60 bg-primary/10 px-3 py-1 text-xs font-bold uppercase text-primary"
                  data-mvp-badge
                >
                  <Crown className="size-3.5" aria-hidden />
                  {t("team.mvp.badge").replace("{nick}", m.mvp.nickname)}
                </span>
              ) : (
                <span className="text-xs text-muted-foreground">{t("team.mvp.insufficient")}</span>
              )}
              {m.mvp ? (
                <span className="w-full text-xs text-muted-foreground">
                  {m.mvp.reasons.map((r) => reason(r.component, r.value)).join(" · ")}
                  {m.mvpState === "PARTIAL"
                    ? ` · ${t("team.mvp.partial").replace("{n}", String(m.coverage.withMetrics)).replace("{t}", String(m.coverage.recognized))}`
                    : ""}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      </section>

      <section className="space-y-3" data-stats-evolution>
        <h2 className="font-display text-lg font-bold text-foreground">
          {t("team.stats.evolution")}
        </h2>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {s.evolution.map((e) => (
            <div key={e.window} className="rounded-lg border border-border/70 p-3 text-sm">
              <div className="text-xs uppercase text-muted-foreground">
                {t("team.stats.lastN").replace("{n}", String(e.window))}
              </div>
              <div className="font-display text-xl font-bold text-foreground">
                {e.winRate === null ? "—" : `${e.winRate}%`}
              </div>
              <div className="text-xs text-muted-foreground">
                {e.previousWinRate === null
                  ? t("team.stats.notEnough")
                  : `${t("team.stats.before")} ${e.previousWinRate}%`}
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="space-y-3" data-stats-lineups>
        <h2 className="font-display text-lg font-bold text-foreground">
          {t("team.stats.lineups")}
        </h2>
        <ul className="space-y-2 text-sm">
          {s.lineups.slice(0, 8).map((l) => (
            <li key={l.members.join("|")} className={cn(card, "flex flex-wrap items-center gap-3")}>
              <span className="font-semibold text-foreground">{l.nicknames.join(" · ")}</span>
              <span className="text-muted-foreground">
                {l.matches} · {l.winRate === null ? "—" : `${l.winRate}%`}
              </span>
              {!l.current ? (
                <span className="text-xs uppercase text-muted-foreground">
                  {t("team.stats.previousLineup")}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      </section>

      <section className="space-y-3" data-stats-pairs>
        <h2 className="font-display text-lg font-bold text-foreground">{t("team.stats.pairs")}</h2>
        <p className="text-xs text-muted-foreground">{t("team.stats.pairsNote")}</p>
        <ul className="grid gap-2 text-sm sm:grid-cols-2">
          {s.pairs.slice(0, 10).map((p) => (
            <li key={`${p.a}|${p.b}`} className={cn(card, !p.enoughSample && "opacity-70")}>
              <span className="font-semibold text-foreground">
                {p.aName} + {p.bName}
              </span>
              <span className="block text-muted-foreground">
                {t("team.stats.together").replace("{n}", String(p.matches))} ·{" "}
                {p.winRate === null ? "—" : `${p.winRate}%`}
                {!p.enoughSample ? ` · ${t("team.stats.smallSample")}` : ""}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section className="space-y-3" data-stats-chemistry>
        <h2 className="font-display text-lg font-bold text-foreground">
          {t("team.stats.chem.title")}
        </h2>
        <p className="text-xs text-muted-foreground">{t("team.stats.chem.note")}</p>
        {s.chemistry.length === 0 ? (
          <p className="text-sm text-muted-foreground" data-stats-chemistry-empty>
            {t("team.stats.chem.empty")}
          </p>
        ) : (
          <ul className="grid gap-2 text-sm sm:grid-cols-2">
            {s.chemistry.slice(0, 10).map((p) => (
              <li
                key={`${p.a}|${p.b}`}
                className={cn(card, p.status !== "ok" && "opacity-70")}
                data-chem-status={p.status}
              >
                <span className="font-semibold text-foreground">
                  {p.aName} + {p.bName}
                </span>
                <span className="block text-xs text-muted-foreground">
                  {t("team.stats.chem.sample")
                    .replace("{r}", String(p.sharedRounds))
                    .replace("{m}", String(p.matches))}
                </span>
                {p.status === "ok" && p.per100 ? (
                  <dl className="mt-1 grid grid-cols-2 gap-x-3 gap-y-0.5">
                    <dt className="text-muted-foreground">{t("team.stats.chem.trades")}</dt>
                    <dd className="text-right font-medium text-foreground">{p.per100.trades}</dd>
                    <dt className="text-muted-foreground">{t("team.stats.chem.flashAssists")}</dt>
                    <dd className="text-right font-medium text-foreground">
                      {p.per100.flashAssists}
                    </dd>
                    <dt className="text-muted-foreground">{t("team.stats.chem.killAssists")}</dt>
                    <dd className="text-right font-medium text-foreground">
                      {p.per100.killAssists}
                    </dd>
                    <dt className="text-muted-foreground">{t("team.stats.chem.teamFlashes")}</dt>
                    <dd className="text-right font-medium text-foreground">
                      {p.per100.teamFlashes}
                    </dd>
                  </dl>
                ) : (
                  <span className="mt-1 block text-muted-foreground">
                    {t("team.stats.chem.insufficient")}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
