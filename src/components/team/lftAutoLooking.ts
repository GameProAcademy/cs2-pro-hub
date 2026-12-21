/**
 * CS2 PRO TIMES — turning the public profile ON puts the LFT status on "Procurando time"
 * ("looking"), whatever status was selected before (owner decision, 21/12/2026). Called by the
 * shared public-profile switch after the server confirmed the change, so the RPC (which requires
 * the public profile to list a player) already sees it.
 */
import type { QueryClient } from "@tanstack/react-query";

import { getMyLft, saveMyLft, type LftProfile } from "@/lib/team/teamFinder.functions";

export const MY_LFT_KEY = ["team", "my-lft"] as const;

export const EMPTY_LFT: LftProfile = {
  status: "unavailable",
  title: "",
  bio: "",
  primaryRole: null,
  secondaryRoles: [],
  maps: [],
  languages: [],
  region: null,
  country: null,
  days: [],
  periods: [],
  goal: null,
  experience: "",
  wantsStarter: true,
  wantsSubstitute: false,
};

/** The LFT profile to save once the public profile is on: same data, status "looking". */
export function lookingAfterPublic(current: LftProfile | null): LftProfile {
  return { ...(current ?? EMPTY_LFT), status: "looking" };
}

export async function setLftLookingAfterPublicOn(qc: QueryClient): Promise<void> {
  try {
    const mine = await getMyLft();
    if (mine.lft?.status !== "looking") await saveMyLft({ data: lookingAfterPublic(mine.lft) });
  } finally {
    await qc.invalidateQueries({ queryKey: MY_LFT_KEY });
    void qc.invalidateQueries({ queryKey: ["team", "finder"] });
  }
}
