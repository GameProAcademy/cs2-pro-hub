/** Draft, saved copy and save action of /profile (one instance, held by the page). */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useSavePlayerProfile } from "@/hooks/usePlayerProfile";
import type { PlayerProfilePayload } from "@/lib/profile.functions";
import {
  draftFromProfile,
  draftToInput,
  isDraftDirty,
  type ProfileDraft,
} from "@/lib/profile/profileDraft";
import { detectCountryCode } from "@/lib/profile/taxonomy";

export function useProfileDraft(profile: PlayerProfilePayload | undefined, locale: string) {
  const save = useSavePlayerProfile();
  const inFlight = useRef(false);
  const [base, setBase] = useState<ProfileDraft | null>(null);
  const [draft, setDraft] = useState<ProfileDraft | null>(null);

  // Hydrated once: a background refetch never overwrites what the player is typing.
  useEffect(() => {
    if (!profile || base) return;
    const first = draftFromProfile(profile, detectCountryCode({ fallbackLocale: locale }));
    setBase(first);
    setDraft(first);
  }, [profile, base, locale]);

  const dirty = useMemo(() => Boolean(draft && base && isDraftDirty(draft, base)), [draft, base]);
  /** The browser suggested a country that is not stored yet: saving confirms it. */
  const countrySuggested = Boolean(profile && !profile.country && draft?.country);
  const update = useCallback(
    (change: (d: ProfileDraft) => ProfileDraft) => setDraft((d) => (d ? change(d) : d)),
    [],
  );
  const discard = useCallback(() => {
    setDraft(base);
    save.reset();
  }, [base, save]);
  const submit = useCallback(() => {
    // The ref closes the gap between two submits in the same frame (isPending is one render late).
    if (!draft || inFlight.current) return;
    inFlight.current = true;
    save.mutate(draftToInput(draft), {
      onSuccess: (payload) => {
        const next = draftFromProfile(payload);
        setBase(next);
        setDraft(next);
      },
      onSettled: () => {
        inFlight.current = false;
      },
    });
  }, [draft, save]);

  return {
    draft,
    dirty,
    countrySuggested,
    update,
    discard,
    submit,
    saving: save.isPending,
    failed: save.isError,
    saved: save.isSuccess,
  };
}
export type ProfileDraftState = ReturnType<typeof useProfileDraft>;
