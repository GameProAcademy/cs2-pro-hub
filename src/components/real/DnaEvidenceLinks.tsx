/**
 * VGL 7.0 — Player DNA evidence links: each dimension of the OFFICIAL radar opens the pages
 * holding the events behind it. Navigation only: no value is recomputed, no second radar.
 */
import { Link } from "@tanstack/react-router";

import { useT, type TranslationKey } from "@/i18n";
import type { DnaDimension } from "@/types";

type Target =
  | "duels"
  | "deaths"
  | "arsenal"
  | "maps"
  | "replay"
  | "utility"
  | "rounds"
  | "moments"
  | "matches"
  | "evolution";

/** Dimension → pages holding its evidence (existing routes only). */
export const DNA_EVIDENCE: Record<DnaDimension, Target[]> = {
  aim: ["duels", "arsenal"],
  dueling: ["duels", "deaths"],
  survivability: ["deaths", "replay"],
  positioning: ["maps", "replay", "deaths"],
  utility: ["utility"],
  decision_making: ["rounds", "moments"],
  teamplay: ["duels", "rounds"],
  economy: ["rounds"],
  clutch: ["rounds", "moments"],
  consistency: ["matches", "evolution"],
};

const PATH: Record<Target, string> = {
  duels: "/duels",
  deaths: "/deaths",
  arsenal: "/arsenal",
  maps: "/maps",
  replay: "/replay",
  utility: "/utility",
  rounds: "/rounds",
  moments: "/moments",
  matches: "/matches",
  evolution: "/evolution",
};

export function DnaEvidenceLinks({ dimension }: { dimension: DnaDimension }) {
  const t = useT();
  const targets = DNA_EVIDENCE[dimension] ?? [];
  if (!targets.length) return null;
  return (
    <nav aria-label={t("dnaev.title")} className="mt-3 space-y-1.5" data-dna-evidence={dimension}>
      <p className="font-mono text-xs uppercase tracking-[0.16em] text-muted-foreground">
        {t("dnaev.title")}
      </p>
      <div className="flex flex-wrap gap-1.5">
        {targets.map((k) => (
          <Link
            key={k}
            to={PATH[k]}
            className="inline-flex min-h-9 items-center rounded-md border border-border px-2.5 text-xs font-medium text-foreground hover:border-primary/60 hover:bg-primary/10"
            data-dna-evidence-link={k}
          >
            {t(`dnaev.link.${k}` as TranslationKey)}
          </Link>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">{t("dnaev.note")}</p>
    </nav>
  );
}
