/**
 * Detected players of "Quem é você nesta demo?" as the two teams of the demo, side by side
 * (owner request 2026-12-18). Used by the /upload dialog and by the onboarding overlay.
 *
 * - Two columns (5 + 5): grouped by the side each player had in his first round; the team that
 *   started as CT on the left. A header appears only when the demo carries the team's name.
 * - Fallback: the original single list, when the players cannot be split into two teams.
 * Radios keep the original contract: the DOM carries only the index, the key stays in state.
 */
import { useT } from "@/i18n";
import { fill } from "@/lib/format";
import { teamColumns, type TeamGroup } from "@/lib/pipeline/identityTeams";
import { cn } from "@/lib/utils";

export interface IdentityTeamParticipant {
  participantKey: string;
  nickname: string | null;
  team: string | null;
  group?: TeamGroup | undefined;
}

export function IdentityTeamColumns({
  participants,
  selected,
  onSelect,
  name,
}: {
  participants: readonly IdentityTeamParticipant[];
  selected: string | null;
  onSelect: (participantKey: string) => void;
  /** Radio group name (unique per job). */
  name: string;
}) {
  const t = useT();
  const columns = teamColumns(participants);

  const option = (participant: IdentityTeamParticipant, index: number, compact: boolean) => (
    <label
      key={participant.participantKey}
      className={cn(
        "flex min-h-11 cursor-pointer items-center gap-2.5 rounded-md border text-sm transition-colors focus-within:ring-2 focus-within:ring-ring",
        compact ? "px-2.5 py-2" : "px-3 py-2.5",
        selected === participant.participantKey
          ? "border-primary bg-primary/10 text-foreground ring-1 ring-primary/30"
          : "border-border bg-background/40 text-foreground hover:border-primary/30",
      )}
      data-identity-option
    >
      <input
        type="radio"
        name={name}
        value={String(index)}
        checked={selected === participant.participantKey}
        onChange={() => onSelect(participant.participantKey)}
        className="size-4 shrink-0 accent-primary"
      />
      <span className="min-w-0 break-words font-medium">
        {participant.nickname ?? fill(t("pipeline.identify.unnamed"), { n: index + 1 })}
      </span>
    </label>
  );

  if (!columns) {
    return (
      <div className="space-y-2" data-identity-teams="list">
        {participants.map((participant, index) => (
          <div key={participant.participantKey}>
            {option(participant, index, false)}
            {participant.team ? (
              <span className="mt-0.5 block px-3 text-xs text-muted-foreground">
                {participant.team}
              </span>
            ) : null}
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-2 gap-2 sm:gap-3" data-identity-teams="columns">
      {columns.map((column, c) => (
        <div key={c} className="min-w-0 space-y-2" data-identity-team-column={c}>
          {column.label ? (
            <p
              className="truncate border-b border-border/70 pb-1 font-display text-sm font-semibold text-foreground"
              title={column.label}
              data-identity-team-name
            >
              {column.label}
            </p>
          ) : null}
          {column.members.map(({ participant, index }) => option(participant, index, true))}
        </div>
      ))}
    </div>
  );
}
