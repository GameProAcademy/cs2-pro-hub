/**
 * Profile Experience 2.0 — the editable copy of the profile, as pure functions. The page keeps ONE
 * draft above the areas, so moving between them never loses what the player typed.
 */
import type { PlayerProfilePayload, SavePlayerProfileInput } from "@/lib/profile.functions";

export interface ProfileDraft {
  displayName: string;
  nickname: string;
  team: string;
  country: string | null;
  mainPlatform: string | null;
  currentLevel: string | null;
  experience: string | null;
  roleCodes: string[];
  primaryRole: string | null;
  /** The first goal is the main one (same rule as the server). */
  goalCodes: string[];
}

/** Same limits as the server schema (`saveSchema`). */
export const PROFILE_LIMITS = { displayName: 80, nickname: 32, team: 60 } as const;

/** Persisted values always win; the detected country only fills an empty one. */
export function draftFromProfile(
  profile: PlayerProfilePayload,
  detectedCountry: string | null = null,
): ProfileDraft {
  return {
    displayName: profile.displayName ?? "",
    nickname: profile.nickname ?? "",
    team: profile.team ?? "",
    country: profile.country ?? detectedCountry,
    mainPlatform: profile.mainPlatform,
    currentLevel: profile.currentLevel,
    experience: profile.experience,
    roleCodes: [...profile.roleCodes],
    primaryRole: profile.primaryRoleCode,
    goalCodes: [...profile.goals]
      .sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary))
      .map((g) => g.code),
  };
}

const sameSet = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((x) => b.includes(x));

export function isDraftDirty(draft: ProfileDraft, base: ProfileDraft): boolean {
  return (
    draft.displayName.trim() !== base.displayName.trim() ||
    draft.nickname.trim() !== base.nickname.trim() ||
    draft.team.trim() !== base.team.trim() ||
    draft.country !== base.country ||
    draft.mainPlatform !== base.mainPlatform ||
    draft.currentLevel !== base.currentLevel ||
    draft.experience !== base.experience ||
    draft.primaryRole !== base.primaryRole ||
    !sameSet(draft.roleCodes, base.roleCodes) ||
    !sameSet(draft.goalCodes, base.goalCodes) ||
    (draft.goalCodes[0] ?? null) !== (base.goalCodes[0] ?? null)
  );
}

/** Adds or removes a role; the main role leaves with it, and a single role is the main one. */
export function toggleRole(draft: ProfileDraft, code: string): ProfileDraft {
  const roleCodes = draft.roleCodes.includes(code)
    ? draft.roleCodes.filter((r) => r !== code)
    : [...draft.roleCodes, code];
  const kept =
    draft.primaryRole && roleCodes.includes(draft.primaryRole) ? draft.primaryRole : null;
  return {
    ...draft,
    roleCodes,
    primaryRole: kept ?? (roleCodes.length === 1 ? (roleCodes[0] ?? null) : null),
  };
}

export function toggleGoal(draft: ProfileDraft, code: string): ProfileDraft {
  return {
    ...draft,
    goalCodes: draft.goalCodes.includes(code)
      ? draft.goalCodes.filter((g) => g !== code)
      : [...draft.goalCodes, code],
  };
}

export function makePrimaryGoal(draft: ProfileDraft, code: string): ProfileDraft {
  return { ...draft, goalCodes: [code, ...draft.goalCodes.filter((g) => g !== code)] };
}

export function draftToInput(draft: ProfileDraft): SavePlayerProfileInput {
  return {
    displayName: draft.displayName,
    nickname: draft.nickname,
    team: draft.team,
    country: draft.country as never,
    mainPlatform: draft.mainPlatform as never,
    currentLevel: draft.currentLevel as never,
    experience: draft.experience as never,
    roleCodes: draft.roleCodes as never,
    primaryRoleCode: draft.primaryRole as never,
    goalCodes: draft.goalCodes as never,
    primaryGoalCode: (draft.goalCodes[0] ?? null) as never,
  };
}
