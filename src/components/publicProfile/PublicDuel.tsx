/**
 * VGL 5.2 (17): comparing two public profiles as a 1v1 "duel" screen — split in two on desktop,
 * each player on one side, VS in the middle, and every metric as a tug-of-war row with the side
 * that is ahead highlighted. Same rows, same verdict rule and same note as the comparison table
 * (`comparePublicProfiles`): nobody is declared better overall, metrics are only counted.
 */
import { Crown } from "lucide-react";

import fallbackSymbol from "@/assets/gamepro-symbol.png";
import { DnaRadarA, type RadarAxis } from "@/components/charts/DnaRadarA";
import { MapArt, MapEmblem } from "@/components/cs2/Cs2Art";
import { mapDisplayName } from "@/lib/cs2/maps";
import { CountryFlag } from "@/components/common/CountryFlag";
import { GameIcon } from "@/components/common/GameIcon";
import { useI18n, type TranslationKey } from "@/i18n";
import { fill, formatNumber } from "@/lib/format";
import {
  COMPARE_MIN_MATCHES,
  comparePublicProfiles,
  type CompareRow,
  type PublicProfile,
} from "@/lib/publicProfile/publicProfile";
import { countryName } from "@/lib/profile/taxonomy";
import { cn } from "@/lib/utils";
import type { DnaDimension } from "@/types";

import { formatCompareValue } from "./PublicProfileView";
import { DuelWeaponIdentity } from "./WeaponIdentity";

const nameOf = (p: PublicProfile) => p.identity.nickname ?? p.identity.publicId;

function Fighter({ p, side, wins }: { p: PublicProfile; side: "A" | "B"; wins: number }) {
  const { t, intlTag } = useI18n();
  return (
    <div
      className={cn(
        "relative isolate flex min-w-0 flex-col items-center gap-3 rounded-2xl border p-4 text-center sm:p-6",
        side === "A"
          ? "border-primary/40 bg-gradient-to-br from-primary/15 via-card to-card"
          : "border-side-ct/40 bg-gradient-to-bl from-side-ct/15 via-card to-card",
      )}
      data-duel-fighter={side}
    >
      <div
        className={cn(
          "size-20 overflow-hidden rounded-2xl border-2 bg-elevated sm:size-24",
          side === "A"
            ? "border-primary/70 shadow-[0_0_32px_-8px_var(--primary)]"
            : "border-side-ct/70 shadow-[0_0_32px_-8px_var(--side-ct)]",
        )}
      >
        <img
          src={p.identity.avatarUrl ?? fallbackSymbol}
          alt=""
          className={cn(
            "size-full",
            p.identity.avatarUrl ? "object-cover" : "object-contain p-3 opacity-80",
          )}
        />
      </div>
      <div className="min-w-0">
        <p className="break-words font-display text-2xl font-semibold uppercase leading-tight tracking-wide sm:text-3xl">
          {nameOf(p)}
        </p>
        {p.identity.country ? (
          <p className="mt-1 text-xs text-muted-foreground">
            <CountryFlag code={p.identity.country} className="mr-1" />
            {countryName(p.identity.country, intlTag)}
          </p>
        ) : null}
      </div>
      <div className="flex items-baseline gap-1.5">
        <span className="font-mono text-xs uppercase tracking-[0.2em] text-muted-foreground">
          {t("vgl5.pub.score")}
        </span>
        <span className="font-display text-3xl font-semibold tabular-nums">
          {p.score.value === null ? "—" : formatNumber(p.score.value, intlTag, 0)}
        </span>
      </div>
      {/* VGL 5.3 (1): each player's best map in the duel. */}
      <div className="w-full" data-duel-best-map={side}>
        <p className="mb-1.5 font-mono text-xs uppercase tracking-[0.18em] text-muted-foreground">
          {t("vgl5.pub.bestMap")}
        </p>
        {p.maps.best ? (
          <MapArt
            map={p.maps.best.map}
            overlay="soft"
            className="rounded-lg border border-border px-3 py-2.5"
          >
            <div className="flex items-center justify-center gap-2.5">
              <MapEmblem map={p.maps.best.map} className="size-9" />
              <div className="text-left">
                <p className="font-display text-lg font-semibold uppercase leading-none">
                  {mapDisplayName(p.maps.best.map)}
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {fill(t("bestMap.matches"), { n: p.maps.best.matches })}
                </p>
              </div>
            </div>
          </MapArt>
        ) : (
          <p className="rounded-lg border border-dashed border-border px-3 py-3 text-xs text-muted-foreground">
            {t("vgl5.pub.insufficient")}
          </p>
        )}
      </div>
      <p
        className={cn(
          "rounded-full border px-3 py-1 font-mono text-xs uppercase tracking-[0.16em]",
          side === "A" ? "border-primary/40 text-primary" : "border-side-ct/40 text-side-ct",
        )}
        data-duel-wins={wins}
      >
        {fill(t("vgl52.duel.wins"), { n: wins })}
      </p>
    </div>
  );
}

function DuelRow({ r, a, b }: { r: CompareRow; a: string; b: string }) {
  const { t, intlTag } = useI18n();
  const max = Math.max(Math.abs(r.a ?? 0), Math.abs(r.b ?? 0)) || 1;
  const wa = r.a === null ? 0 : (Math.abs(r.a) / max) * 100;
  const wb = r.b === null ? 0 : (Math.abs(r.b) / max) * 100;
  const label = t(`vgl5.pub.metric.${r.key}` as TranslationKey);
  const verdictText =
    r.key === "hsPercent"
      ? t("vgl5.pub.compare.context")
      : r.verdict === "A"
        ? fill(t("vgl5.pub.compare.ahead"), { name: a })
        : r.verdict === "B"
          ? fill(t("vgl5.pub.compare.ahead"), { name: b })
          : t(`vgl5.pub.compare.${r.verdict}` as TranslationKey);
  const winA = r.verdict === "A" && r.key !== "hsPercent";
  const winB = r.verdict === "B" && r.key !== "hsPercent";
  return (
    <li
      className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 sm:gap-4"
      data-compare-row={r.key}
      data-compare-verdict={r.verdict}
      aria-label={`${label}: ${a} ${formatCompareValue(r.key, r.a, intlTag)}, ${b} ${formatCompareValue(r.key, r.b, intlTag)} — ${verdictText}`}
    >
      <div className="flex min-w-0 items-center justify-end gap-2">
        {winA ? <Crown className="size-4 shrink-0 text-primary" aria-hidden /> : null}
        <span
          className={cn(
            "font-mono text-sm tabular-nums sm:text-base",
            winA ? "font-semibold text-primary" : "text-foreground",
          )}
        >
          {formatCompareValue(r.key, r.a, intlTag)}
        </span>
        <span className="relative hidden h-2.5 w-full max-w-56 overflow-hidden rounded-full bg-muted sm:block">
          <span
            className={cn(
              "absolute inset-y-0 right-0 rounded-full",
              winA ? "bg-primary shadow-[0_0_10px_var(--primary)]" : "bg-foreground/35",
            )}
            style={{ width: `${wa}%` }}
          />
        </span>
      </div>
      <div className="flex w-24 flex-col items-center text-center sm:w-32">
        <span className="text-xs font-semibold uppercase tracking-wide text-foreground sm:text-sm">
          {label}
        </span>
        <span className="text-xs leading-tight text-muted-foreground">{verdictText}</span>
      </div>
      <div className="flex min-w-0 items-center gap-2">
        <span className="relative hidden h-2.5 w-full max-w-56 overflow-hidden rounded-full bg-muted sm:block">
          <span
            className={cn(
              "absolute inset-y-0 left-0 rounded-full",
              winB ? "bg-side-ct shadow-[0_0_10px_var(--side-ct)]" : "bg-foreground/35",
            )}
            style={{ width: `${wb}%` }}
          />
        </span>
        <span
          className={cn(
            "font-mono text-sm tabular-nums sm:text-base",
            winB ? "font-semibold text-side-ct" : "text-foreground",
          )}
        >
          {formatCompareValue(r.key, r.b, intlTag)}
        </span>
        {winB ? <Crown className="size-4 shrink-0 text-side-ct" aria-hidden /> : null}
      </div>
    </li>
  );
}

function DuelRadar({ p, side }: { p: PublicProfile; side: "A" | "B" }) {
  const { t } = useI18n();
  const ready = p.dna.state === "READY" && p.dna.dimensions.some((d) => d.value !== null);
  const axes: RadarAxis[] = p.dna.dimensions.map((d) => ({
    dimension: d.dimension as DnaDimension,
    value: d.value,
    status: d.value === null ? "NO_SAMPLE" : "MEASURED",
  }));
  return (
    <div
      className="surface-panel min-w-0 rounded-xl border border-border p-4"
      data-duel-radar={side}
    >
      <p
        className={cn(
          "mb-2 flex items-center gap-2 font-mono text-xs uppercase tracking-[0.18em]",
          side === "A" ? "text-primary" : "text-side-ct",
        )}
      >
        <GameIcon name="dna" className="size-3.5" />
        {t("vgl5.pub.dna")} · {nameOf(p)}
      </p>
      {ready ? (
        <DnaRadarA axes={axes} selected={null} />
      ) : (
        <p className="text-sm text-muted-foreground">{t("vgl5.pub.insufficient")}</p>
      )}
    </div>
  );
}

export function PublicDuel({ a, b }: { a: PublicProfile; b: PublicProfile }) {
  const { t } = useI18n();
  const rows = comparePublicProfiles(a, b);
  const winsA = rows.filter((r) => r.verdict === "A" && r.key !== "hsPercent").length;
  const winsB = rows.filter((r) => r.verdict === "B" && r.key !== "hsPercent").length;
  return (
    <section
      aria-labelledby="duel-title"
      className="surface-panel vgl-grid relative isolate overflow-hidden rounded-2xl border border-border p-4 sm:p-6"
      data-public-duel
      data-public-compare
    >
      <span
        aria-hidden
        className="pointer-events-none absolute inset-y-0 left-1/2 -z-10 w-px bg-gradient-to-b from-transparent via-border-strong to-transparent"
      />
      <h2 id="duel-title" className="sr-only">
        {fill(t("vgl52.duel.title"), { a: nameOf(a), b: nameOf(b) })}
      </h2>
      <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 sm:gap-6">
        <Fighter p={a} side="A" wins={winsA} />
        <div className="flex flex-col items-center gap-2" aria-hidden>
          <span className="flex size-14 items-center justify-center rounded-full border-2 border-primary bg-background font-display text-xl font-bold italic text-primary shadow-[0_0_30px_-4px_var(--primary)] sm:size-20 sm:text-3xl">
            VS
          </span>
          <span className="font-mono text-sm tabular-nums text-muted-foreground">
            {winsA} : {winsB}
          </span>
        </div>
        <Fighter p={b} side="B" wins={winsB} />
      </div>
      <ol className="mt-6 space-y-3 border-t border-border pt-5" data-duel-rows>
        {rows.map((r) => (
          <DuelRow key={r.key} r={r} a={nameOf(a)} b={nameOf(b)} />
        ))}
      </ol>
      <DuelWeaponIdentity a={a} b={b} />
      <div className="mt-6 grid gap-4 md:grid-cols-2">
        <DuelRadar p={a} side="A" />
        <DuelRadar p={b} side="B" />
      </div>
      <p className="mt-4 text-xs text-muted-foreground">
        {fill(t("vgl5.pub.compare.note"), { n: COMPARE_MIN_MATCHES })}
      </p>
    </section>
  );
}
