/**
 * cs2.match-result.v1 — shapes the rows of `match_result_inputs` (migration 20261129160000) into
 * the engine's input. Pure. The winner of each round is exactly what every other screen uses
 * (`determinedWinnerSide`, round-winner-evidence-v1): a non-confirmed evidence is no winner.
 */
import { determinedWinnerSide, winnerEvidenceFromMetadata } from "@/lib/rounds/winnerEvidence";
import type { MatchResultRoundsInput } from "@/lib/playerOverview";
import type { ResultRound, Side } from "./matchResult";

export interface MatchResultInputsRow {
  match_id: string;
  own_keys: string[] | null;
  rounds: unknown;
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);

export function parseResultRounds(value: unknown): ResultRound[] | null {
  if (!Array.isArray(value)) return null;
  const out: ResultRound[] = [];
  for (const raw of value) {
    if (!isObj(raw) || !Number.isInteger(raw["n"])) continue;
    const metadata = raw["m"] ?? null;
    const sides: Record<string, Side> = {};
    if (isObj(raw["s"]))
      for (const [key, side] of Object.entries(raw["s"]))
        if (side === "CT" || side === "T") sides[key] = side;
    out.push({
      round: raw["n"] as number,
      winnerSide: determinedWinnerSide({
        winner_side: typeof raw["w"] === "string" ? raw["w"] : null,
        metadata,
      }),
      evidenced: winnerEvidenceFromMetadata(metadata)?.status === "confirmed",
      winReason: typeof raw["r"] === "string" ? raw["r"] : null,
      sides,
    });
  }
  return out;
}

export function resultInputsFromRows(
  rows: MatchResultInputsRow[],
): Map<string, MatchResultRoundsInput> {
  return new Map(
    rows.map((row) => [
      row.match_id,
      {
        ownKeys: (row.own_keys ?? []).filter((k) => typeof k === "string"),
        rounds: parseResultRounds(row.rounds),
      },
    ]),
  );
}
