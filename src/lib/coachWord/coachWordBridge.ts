/**
 * VGL 5.0 — "Talk to the Coach" from a Palavra do Treinador card: opens the AI Coach drawer on
 * the current page with a suggested question in the composer. Nothing is sent automatically:
 * the player reviews and sends it. A browser event keeps the card decoupled from the drawer.
 */
import type { CoachFocusHint } from "@/lib/coach/coachScreen";

export const OPEN_COACH_EVENT = "cs2pro:open-coach";
export const COACH_DNA_HISTORY_KEY = ["player", "dna", "history"] as const;

export interface OpenCoachDetail {
  draft: string;
  /**
   * VGL 7.0.1: what the question is about (a moment, a round, a map) when the page URL does not
   * say it. Ids are only hints: the server reads them through the caller's own data.
   */
  focus?: CoachFocusHint | undefined;
}

export function openCoachWith(draft: string, focus?: CoachFocusHint): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<OpenCoachDetail>(OPEN_COACH_EVENT, {
      detail: { draft: draft.slice(0, 600), ...(focus ? { focus } : {}) },
    }),
  );
}
