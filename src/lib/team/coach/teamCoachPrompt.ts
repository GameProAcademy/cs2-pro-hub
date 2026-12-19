/**
 * CS2 PRO TIMES — Team Coach prompt `team-coach-v1` (T13). ISOLATED from the individual AI Coach:
 * its own prompt and context; the individual coach prompt/context are not imported or changed.
 * Pure: builds the system prompt and the compact, authorized team context.
 */
import type { TeamStats } from "@/lib/team/teamAnalytics.functions";
import type { FindingsResult } from "@/lib/team/teamFindings";

export const TEAM_COACH_PROMPT_VERSION = "team-coach-v1";
export const TEAM_COACH_HOURLY_LIMIT = 20;
export const TEAM_COACH_MAX_QUESTION = 600;

const LANG: Record<string, string> = {
  "pt-BR": "português do Brasil",
  "pt-PT": "português europeu",
  en: "English",
  es: "español",
  fr: "français",
};

export function teamCoachSystemPrompt(locale: string): string {
  return [
    `You are the CS2 INSIGHTS Team Coach (${TEAM_COACH_PROMPT_VERSION}) for one Counter-Strike 2 team.`,
    `Answer in ${LANG[locale] ?? "English"}.`,
    "Use ONLY the TEAM CONTEXT below. Never invent numbers, matches, rounds or players.",
    "Every recommendation must cite its evidence: the metric and value, the sample size, and the match/round when the context gives one.",
    "If the sample is small (fewer than 3 team matches, or a finding with few rounds), say so and treat it as a hypothesis.",
    "There is NO team score. Never create one. The CS2 PRO Score is individual and must not be adjusted or combined.",
    "Talk about team decisions. Do not rank players or assign blame; when a player is mentioned, it is only to describe a role or an official metric.",
    "Pair records are observed association, not causation.",
    "Keep answers short: up to 3 concrete recommendations, each with its evidence line.",
  ].join("\n");
}

/** Compact JSON context: team aggregates, findings, open actions and playbook titles only. */
export function teamCoachContext(input: {
  stats: TeamStats | null;
  findings: FindingsResult | null;
  openActions: string[];
  playbook: Array<{ title: string; map: string; side: string; kind: string }>;
}): string {
  const s = input.stats;
  const ctx = {
    overview: s
      ? {
          matches: s.overview.matches,
          record: `${s.overview.wins}-${s.overview.losses}-${s.overview.draws}`,
          winRate: s.overview.winRate,
          maps: s.overview.maps.slice(0, 10),
          recentForm: s.overview.recentForm,
        }
      : null,
    players: s
      ? s.players.slice(0, 8).map((p) => ({
          nick: p.nickname,
          current: p.current,
          matches: p.matches,
          withMetrics: p.withMetrics,
          mvps: p.mvps,
          rating: p.rating,
          adr: p.adr,
          kast: p.kast,
          openingNet: p.openingNet,
          tradeKills: p.tradeKills,
          clutchWins: p.clutchWins,
          individualProScore: p.proScore,
        }))
      : [],
    pairs: s
      ? s.pairs
          .filter((p) => p.enoughSample)
          .slice(0, 6)
          .map((p) => ({ a: p.aName, b: p.bName, matches: p.matches, winRate: p.winRate }))
      : [],
    evolution: s?.evolution ?? [],
    findings: input.findings
      ? {
          analyzedRounds: input.findings.analyzedRounds,
          items: input.findings.findings.map((f) => ({
            kind: f.kind,
            type: f.type,
            rounds: f.rounds.length,
            sample: f.sample,
            examples: f.rounds
              .slice(0, 3)
              .map((r) => `match ${r.matchId.slice(0, 8)} round ${r.round}`),
          })),
          unavailable: input.findings.unavailable,
        }
      : null,
    openActions: input.openActions.slice(0, 10),
    playbook: input.playbook.slice(0, 20),
  };
  return `TEAM CONTEXT (JSON):\n${JSON.stringify(ctx)}`;
}
