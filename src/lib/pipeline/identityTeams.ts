/**
 * "Quem é você nesta demo?" in two team columns (owner request 2026-12-18).
 *
 * The 10 detected players are shown as the two teams of the demo, side by side, instead of one
 * long list. A player's column comes from the side he played in the FIRST round he appears in
 * (`round_players`): teammates share it, opponents have the other one, and the halftime swap
 * moves both teams together, so that round fixes the columns. The team that started as CT goes
 * on the left.
 *
 * A column header is the team NAME only when the demo carried one for every member of that
 * column (the same non-side value in `match_participants.team`); otherwise the columns have no
 * header. Nothing is invented: no "Time 1", no side labels (sides swap at the half).
 *
 * When the players cannot be split into exactly two non-empty columns (old matches without
 * round data, a missing side, more than two sides) the caller keeps the original single list.
 */

/** Column of a player: 0 = started as CT (left), 1 = started as T (right), null = unknown. */
export type TeamGroup = 0 | 1 | null;

export interface SideRow {
  participantKey: string | null;
  roundNumber: number | null;
  side: string | null;
}

const SIDE_GROUP: Record<string, 0 | 1> = { CT: 0, T: 1 };

/** participant_key -> column, from the side of the earliest round each player appears in. */
export function teamGroupsFromRounds(rows: readonly SideRow[]): Map<string, 0 | 1> {
  const first = new Map<string, { round: number; side: string }>();
  for (const row of rows) {
    const key = row.participantKey;
    const side = row.side?.trim().toUpperCase();
    if (!key || row.roundNumber == null || !side || !(side in SIDE_GROUP)) continue;
    const seen = first.get(key);
    if (!seen || row.roundNumber < seen.round) first.set(key, { round: row.roundNumber, side });
  }
  const groups = new Map<string, 0 | 1>();
  for (const [key, { side }] of first) groups.set(key, SIDE_GROUP[side]!);
  return groups;
}

/** A team name from the demo, never a side marker. */
export function demoTeamName(team: string | null | undefined): string | null {
  const value = team?.trim();
  if (!value) return null;
  const upper = value.toUpperCase();
  if (
    ["CT", "T", "TERRORIST", "TERRORISTS", "COUNTER-TERRORIST", "COUNTER-TERRORISTS"].includes(
      upper,
    )
  )
    return null;
  if (/^TEAM[\s_-]?[23]$/.test(upper)) return null;
  return value;
}

export interface TeamColumn<P> {
  /** Team name from the demo, or null (no header). */
  label: string | null;
  /** Members in the order they came, with their index in the original list. */
  members: Array<{ participant: P; index: number }>;
}

/**
 * Two columns when every player has a column and both columns have players; otherwise null
 * (the caller shows the single list).
 */
export function teamColumns<P extends { group?: TeamGroup | undefined; team: string | null }>(
  participants: readonly P[],
): [TeamColumn<P>, TeamColumn<P>] | null {
  if (participants.length < 2) return null;
  const columns: [TeamColumn<P>, TeamColumn<P>] = [
    { label: null, members: [] },
    { label: null, members: [] },
  ];
  for (const [index, participant] of participants.entries()) {
    const group = participant.group;
    if (group !== 0 && group !== 1) return null;
    columns[group].members.push({ participant, index });
  }
  if (columns[0].members.length === 0 || columns[1].members.length === 0) return null;
  for (const column of columns) {
    const names = new Set(column.members.map(({ participant }) => demoTeamName(participant.team)));
    const [only] = [...names];
    column.label = names.size === 1 && only ? only : null;
  }
  // Two columns with the same name would say nothing: drop both headers.
  if (columns[0].label && columns[0].label === columns[1].label) {
    columns[0].label = null;
    columns[1].label = null;
  }
  return columns;
}
