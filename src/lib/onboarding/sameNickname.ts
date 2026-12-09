/**
 * Missão 3 (Frente 6) — after the player picks himself in one onboarding demo, the other demos
 * waiting for the choice are checked for the SAME nickname. Only an exact match (same text after
 * trimming, case included) of exactly ONE player in a demo makes that demo a candidate; none or
 * several matches → that demo keeps the full selection. Nothing is attached here: the player must
 * answer "Sim, sou eu", and the server still validates every declaration.
 */
export interface IdentityCandidateInput {
  jobId: string;
  attached: boolean;
  participants: ReadonlyArray<{ participantKey: string; nickname: string | null }>;
}

export interface SameNicknameTarget {
  jobId: string;
  participantKey: string;
}

export function sameNicknameTargets(
  nickname: string | null,
  identities: ReadonlyArray<IdentityCandidateInput>,
): SameNicknameTarget[] {
  const nick = nickname?.trim();
  if (!nick) return [];
  const out: SameNicknameTarget[] = [];
  for (const id of identities) {
    if (id.attached) continue;
    const hits = id.participants.filter((p) => p.participantKey && p.nickname?.trim() === nick);
    if (hits.length === 1) out.push({ jobId: id.jobId, participantKey: hits[0]!.participantKey });
  }
  return out;
}
