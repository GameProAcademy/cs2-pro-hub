/**
 * VGL 6.0 — Dashboard strip: Meu Arsenal, arma mais eficiente, pistola destaque, o que mais me
 * mata, estatística em destaque (deterministic) and the entry to the advanced statistics.
 * Same cached report as /arsenal (one request, shared query key). Real data or an honest state.
 */
import { Link } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";

import { FeatCard, WeaponArt, useWeaponName } from "@/components/arsenal/Arsenal";
import { useArsenal, useArsenalReport } from "@/components/arsenal/ArsenalPage";
import { GameIcon } from "@/components/common/GameIcon";
import { useI18n, useT } from "@/i18n";
import {
  EFFICIENCY_MIN_DAMAGE_EVENTS,
  EFFICIENCY_MIN_ROUNDS,
  type ArsenalFeat,
} from "@/lib/arsenal/arsenal";
import { NOT_AVAILABLE_MARK, fill, formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";

const EMPTY = {};
/** Deterministic "featured stat": the first available in this order. */
const FEATURE_ORDER: ArsenalFeat["key"][] = [
  "longestKill",
  "mostKillsRound",
  "mostKillsMatch",
  "mostHeadshotsMatch",
  "bestKillStreak",
];

function Tile({
  id,
  title,
  to,
  hash,
  weapon,
  tone = "brand",
  children,
}: {
  id: string;
  title: string;
  to: "/arsenal";
  hash?: string | undefined;
  weapon?: string | null | undefined;
  tone?: "brand" | "danger";
  children: ReactNode;
}) {
  return (
    <Link
      to={to}
      {...(hash ? { hash } : {})}
      className={cn(
        "group vgl-lift relative isolate flex min-h-36 flex-col overflow-hidden rounded-xl border bg-gradient-to-br p-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        tone === "danger"
          ? "border-destructive/30 from-destructive/10 via-card to-card hover:border-destructive/60"
          : "border-primary/30 from-primary/10 via-card to-card hover:border-primary/60",
      )}
      data-dash-arsenal={id}
    >
      {weapon ? (
        <WeaponArt
          weapon={weapon}
          className={cn(
            "pointer-events-none absolute -right-4 bottom-2 -z-10 h-16 w-40 opacity-25 transition-opacity group-hover:opacity-45",
            tone === "danger" ? "text-destructive" : "text-primary",
          )}
        />
      ) : null}
      <p className="flex items-center justify-between gap-2 font-mono text-[0.68rem] uppercase tracking-[0.18em] text-muted-foreground">
        {title}
        <ChevronRight
          className="size-3.5 transition-transform group-hover:translate-x-0.5"
          aria-hidden
        />
      </p>
      <div className="mt-2 flex flex-1 flex-col">{children}</div>
    </Link>
  );
}

export function ArsenalDashboardStrip() {
  const t = useT();
  const { intlTag } = useI18n();
  const name = useWeaponName();
  const q = useArsenal();
  const r = useArsenalReport(q.data, EMPTY);
  if (q.isPending || q.isError || !r || r.matches === 0) return null;
  const h = r.highlights;
  const main = h.mostUsed ?? h.mostKills;
  // Pistola principal = most kills (same criterion as the Arsenal page and the public profile).
  const pistol = h.pistolMain;
  const feat = FEATURE_ORDER.map((k) => r.feats.find((f) => f.key === k)).find(Boolean) ?? null;
  const n = (v: number | null, d = 0) => formatNumber(v, intlTag, d);
  const none = (
    <p className="text-sm text-muted-foreground">
      {fill(t("vgl6.hl.insufficient"), {
        events: EFFICIENCY_MIN_DAMAGE_EVENTS,
        rounds: EFFICIENCY_MIN_ROUNDS,
      })}
    </p>
  );
  return (
    <section aria-labelledby="dash-arsenal-title" className="space-y-3" data-dashboard-arsenal>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2
          id="dash-arsenal-title"
          className="flex items-center gap-2 font-display text-lg font-semibold uppercase tracking-wide"
        >
          <GameIcon name="rifle" className="size-5 text-primary" />
          {t("vgl6.dash.title")}
        </h2>
        <Link
          to="/arsenal"
          className="text-sm font-medium text-primary underline-offset-4 hover:underline"
        >
          {t("vgl6.dash.open")}
        </Link>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <Tile id="main" title={t("vgl6.dash.myArsenal")} to="/arsenal" weapon={main?.weapon}>
          {main ? (
            <>
              <p className="font-display text-2xl font-semibold uppercase">{name(main.weapon)}</p>
              <p className="font-mono text-sm text-primary">
                {fill(t("vgl6.unit.kills"), { n: n(main.kills) })}
              </p>
              <p className="mt-auto text-xs text-muted-foreground">
                {fill(t("vgl6.unit.shots"), { n: n(main.shots) })}
              </p>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">{t("vgl6.hl.none")}</p>
          )}
        </Tile>
        <Tile
          id="efficient"
          title={t("vgl6.dash.efficient")}
          to="/arsenal"
          weapon={h.mostEfficient?.weapon}
        >
          {h.mostEfficient ? (
            <>
              <p className="font-display text-2xl font-semibold uppercase">
                {name(h.mostEfficient.weapon)}
              </p>
              <p className="font-mono text-sm text-primary">
                {fill(t("vgl6.unit.dpr"), { v: n(h.mostEfficient.damagePerRound, 1) })}
              </p>
              <p className="mt-auto text-xs text-muted-foreground">
                {fill(t("vgl6.unit.rounds"), { n: h.mostEfficient.rounds })} · {t("vgl6.col.hits")}{" "}
                {n(h.mostEfficient.damageEvents)}
              </p>
            </>
          ) : (
            none
          )}
        </Tile>
        <Tile id="pistol" title={t("vgl6.pub.pistolMain")} to="/arsenal" weapon={pistol?.weapon}>
          {pistol ? (
            <>
              <p className="font-display text-2xl font-semibold uppercase">{name(pistol.weapon)}</p>
              <p className="font-mono text-sm text-primary">
                {fill(t("vgl6.unit.kills"), { n: n(pistol.kills) })}
              </p>
              <p className="mt-auto text-xs text-muted-foreground" data-dash-pistol-others>
                {t("vgl6f.pistols.mostUsed")}:{" "}
                {h.pistolMostUsed ? name(h.pistolMostUsed.weapon) : NOT_AVAILABLE_MARK} ·{" "}
                {t("vgl6.pub.pistolEfficient")}:{" "}
                {h.pistolMostEfficient
                  ? name(h.pistolMostEfficient.weapon)
                  : t("vgl6f.pistols.insufficientShort")}
              </p>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">{t("vgl6f.pistols.noKills")}</p>
          )}
        </Tile>
        <Tile
          id="killsMe"
          title={t("vgl6.dash.killsMe")}
          to="/arsenal"
          hash="arsenal-deaths"
          tone="danger"
          weapon={h.killedMeMost?.weapon}
        >
          {h.killedMeMost ? (
            <>
              <p className="font-display text-2xl font-semibold uppercase">
                {name(h.killedMeMost.weapon)}
              </p>
              <p className="font-mono text-sm text-destructive">
                {fill(t("vgl6.unit.deaths"), { n: n(h.killedMeMost.deaths) })}
              </p>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">{t("vgl6.hl.none")}</p>
          )}
        </Tile>
        {feat ? (
          <div className="flex flex-col gap-1" data-dash-arsenal="feat">
            <p className="font-mono text-[0.68rem] uppercase tracking-[0.18em] text-muted-foreground">
              {t("vgl6.dash.feat")}
            </p>
            <FeatCard f={feat} compact />
          </div>
        ) : null}
        <Tile id="advanced" title={t("vgl6.dash.advanced")} to="/arsenal" hash="arsenal-advanced">
          <p className="text-sm text-muted-foreground">{t("vgl6.dash.advancedHint")}</p>
          <p className="mt-auto font-mono text-xs text-primary">
            {r.combat.multiKills.k2 +
              r.combat.multiKills.k3 +
              r.combat.multiKills.k4 +
              r.combat.multiKills.k5}{" "}
            multi-kills · {n(r.aim.headshots)} HS
          </p>
        </Tile>
      </div>
    </section>
  );
}
