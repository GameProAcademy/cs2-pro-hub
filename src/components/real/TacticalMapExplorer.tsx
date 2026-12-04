/**
 * VGL 7.0.1 — TACTICAL MAP EXPLORER (Match Room → Mapa).
 *
 * ONE radar for the match, four ways to read it — never four maps:
 *  - ELIMINAÇÕES / MORTES: `spatial-heatmap-v1` (layer KILLS / DEATHS) — the player's OWN position
 *    at the tick of each kill / death (never the victim's or the attacker's).
 *  - ROTAS OBSERVADAS / PRESENÇA AMOSTRADA: `cs2.match-movement.v1` (own `round_trajectories`).
 * Each mode brings only its own controls and side panel. Modes and filters live in the URL
 * (`layer`, `mode`, `round`…), so deep links and the replay links keep working.
 */
import { GameIcon, type GameIconName } from "@/components/common/GameIcon";
import { MovementView, type MovementMode } from "@/components/real/MatchMovement";
import { RealHeatmapPage, type HeatmapSearch } from "@/components/real/RealHeatmap";
import { useT, type TranslationKey } from "@/i18n";

export const EXPLORER_MODES = ["kills", "deaths", "routes", "presence"] as const;
export type ExplorerMode = (typeof EXPLORER_MODES)[number];

export interface ExplorerSearch {
  layer?: HeatmapSearch["layer"];
  mode?: MovementMode | undefined;
  side?: HeatmapSearch["side"];
  level?: HeatmapSearch["level"];
  weapon?: string | undefined;
  round?: number | undefined;
}

/** Pure: the mode a URL opens. `mode` (routes/presence) wins; otherwise the heatmap layer. */
export function explorerModeOf(s: ExplorerSearch): ExplorerMode {
  if (s.mode === "routes" || s.mode === "presence") return s.mode;
  return s.layer === "DEATHS" ? "deaths" : "kills";
}

/** Pure: the URL patch for a mode (the other family's parameter is cleared). */
export function explorerPatch(mode: ExplorerMode): ExplorerSearch {
  if (mode === "kills") return { layer: "KILLS", mode: undefined };
  if (mode === "deaths") return { layer: "DEATHS", mode: undefined };
  return { mode, layer: undefined };
}

const ICON: Record<ExplorerMode, GameIconName> = {
  kills: "kill",
  deaths: "skull",
  routes: "rounds",
  presence: "target",
};

export function TacticalMapExplorer({
  matchId,
  map,
  search,
  onSearch,
}: {
  matchId: string;
  map: string | null;
  search: ExplorerSearch;
  onSearch: (patch: ExplorerSearch) => void;
}) {
  const t = useT();
  const mode = explorerModeOf(search);
  return (
    <section className="space-y-5" data-tactical-explorer={mode} aria-labelledby="tme-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2
          id="tme-title"
          className="font-display text-base font-semibold uppercase tracking-wide text-foreground"
        >
          {t("vgl71.explorer.title")}
        </h2>
        <div
          role="group"
          aria-label={t("vgl71.explorer.modes")}
          className="grid w-full grid-cols-2 gap-1 rounded-lg border border-border bg-background/60 p-1 sm:inline-flex sm:w-auto"
          data-explorer-modes
        >
          {EXPLORER_MODES.map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={mode === m}
              onClick={() => onSearch(explorerPatch(m))}
              data-explorer-mode={m}
              className="inline-flex min-h-10 items-center justify-center gap-2 whitespace-nowrap rounded-md px-3 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-secondary aria-pressed:text-foreground aria-pressed:shadow-[inset_0_-2px_0_var(--primary)]"
            >
              <GameIcon name={ICON[m]} className="size-4 shrink-0" />
              {t(`vgl71.mode.${m}` as TranslationKey)}
            </button>
          ))}
        </div>
      </div>
      <p className="text-sm text-muted-foreground" data-explorer-semantics>
        {t(`vgl71.mode.${mode}.semantics` as TranslationKey)}
      </p>
      {mode === "kills" || mode === "deaths" ? (
        <RealHeatmapPage
          explorer
          search={{
            matchId,
            ...(map ? { map } : {}),
            layer: mode === "deaths" ? "DEATHS" : "KILLS",
            side: search.side,
            level: search.level,
            weapon: search.weapon,
          }}
          onSearch={(s) => onSearch({ side: s.side, level: s.level, weapon: s.weapon })}
        />
      ) : (
        <MovementView
          matchId={matchId}
          mode={mode}
          round={search.round ?? null}
          onRound={(round) => onSearch({ round: round ?? undefined })}
        />
      )}
    </section>
  );
}
