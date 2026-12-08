/**
 * Mission 2 — Guided Academy progress on the SERVER (`guided_tour_progress`, RLS: own rows only).
 * The server is the source of truth across devices, browsers and the PWA. UX only: tutorials
 * unlock nothing and nothing reads this table to authorise anything.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const TUTORIAL_PROGRESS_KEY = ["academy", "progress"] as const;

export interface TutorialProgressRow {
  tutorialId: string;
  version: number;
  step: number;
  completed: boolean;
}

export interface TutorialProgressState {
  /** false: the table is not available yet (the app then keeps the local copy only). */
  available: boolean;
  rows: TutorialProgressRow[];
}

const MISSING = new Set(["42P01", "PGRST205", "PGRST202"]);

export const getTutorialProgress = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<TutorialProgressState> => {
    const { data, error } = await context.supabase
      .from("guided_tour_progress" as never)
      .select("tutorial_id, version, step, completed_at")
      .eq("user_id" as never, context.userId as never);
    if (error) {
      if (MISSING.has(error.code ?? "")) return { available: false, rows: [] };
      throw new Error("TUTORIAL_PROGRESS_READ_FAILED");
    }
    return {
      available: true,
      rows: ((data ?? []) as Array<Record<string, unknown>>).map((r) => ({
        tutorialId: String(r["tutorial_id"]),
        version: Number(r["version"]) || 1,
        step: Number(r["step"]) || 0,
        completed: r["completed_at"] != null,
      })),
    };
  });

export const saveTutorialProgress = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        tutorialId: z.string().regex(/^[a-z0-9-]{2,48}$/),
        version: z.number().int().min(1).max(999),
        step: z.number().int().min(0).max(63),
        completed: z.boolean(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { getTutorial } = await import("@/lib/academy/registry");
    if (!getTutorial(data.tutorialId)) throw new Error("TUTORIAL_UNKNOWN");
    const { data: prev } = await context.supabase
      .from("guided_tour_progress" as never)
      .select("version, completed_at")
      .eq("user_id" as never, context.userId as never)
      .eq("tutorial_id" as never, data.tutorialId as never)
      .maybeSingle();
    const prevRow = prev as { version?: number; completed_at?: string | null } | null;
    const row = {
      user_id: context.userId,
      tutorial_id: data.tutorialId,
      version: data.version,
      step: data.step,
      // Completing is sticky for that version: a later "in progress" write (a replay) never
      // un-completes it; a NEW version starts uncompleted.
      ...(data.completed
        ? { completed_at: new Date().toISOString() }
        : prevRow && prevRow.version !== data.version
          ? { completed_at: null }
          : {}),
      updated_at: new Date().toISOString(),
    };
    const { error } = await context.supabase
      .from("guided_tour_progress" as never)
      .upsert(row as never, { onConflict: "user_id,tutorial_id" });
    if (error) {
      if (MISSING.has(error.code ?? "")) return { ok: false as const, reason: "unavailable" };
      throw new Error("TUTORIAL_PROGRESS_WRITE_FAILED");
    }
    return { ok: true as const };
  });
