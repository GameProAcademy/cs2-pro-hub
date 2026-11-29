/**
 * VGL 5.2 (11): the objectives the player declared in the profile, as editable objectives on
 * /goals. Reads `player_profile_goals` (the declaration) and `player_goal_notes` (the player's
 * own title/text, when edited). Everything runs under the owner's session (RLS owns_player).
 * No row in player_goal_notes = the default explanation (i18n) is shown.
 */
import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { GOAL_CODES, type GoalCode } from "@/lib/profile/taxonomy";

export interface ProfileGoalView {
  code: GoalCode;
  primary: boolean;
  title: string | null;
  note: string | null;
  updatedAt: string | null;
}

export interface ProfileGoalsView {
  hasPlayer: boolean;
  goals: ProfileGoalView[];
}

const isGoal = (v: unknown): v is GoalCode =>
  typeof v === "string" && (GOAL_CODES as readonly string[]).includes(v);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function playerId(db: any, userId: string): Promise<string | null> {
  const { data, error } = await db
    .from("player_profiles")
    .select("id")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw new Error("PLAYER_READ_FAILED");
  return data?.id ?? null;
}

export const getMyProfileGoals = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<ProfileGoalsView> => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = context.supabase as any;
    const pid = await playerId(db, context.userId);
    if (!pid) return { hasPlayer: false, goals: [] };
    const [declared, notes] = await Promise.all([
      db.from("player_profile_goals").select("goal_code, is_primary").eq("player_id", pid),
      db
        .from("player_goal_notes")
        .select("goal_code, title, note, updated_at")
        .eq("player_id", pid),
    ]);
    if (declared.error) throw new Error("GOALS_READ_FAILED");
    // Notes are optional: if that read fails the defaults are shown, never an error page.
    const byCode = new Map<string, { title: string | null; note: string; updated_at: string }>(
      (notes.error ? [] : (notes.data ?? [])).map(
        (n: { goal_code: string; title: string | null; note: string; updated_at: string }) => [
          n.goal_code,
          n,
        ],
      ),
    );
    const goals = (declared.data ?? [])
      .filter((g: { goal_code: unknown }) => isGoal(g.goal_code))
      .map((g: { goal_code: GoalCode; is_primary: boolean }) => {
        const n = byCode.get(g.goal_code);
        return {
          code: g.goal_code,
          primary: g.is_primary === true,
          title: n?.title ?? null,
          note: n?.note ?? null,
          updatedAt: n?.updated_at ?? null,
        };
      })
      .sort(
        (a: ProfileGoalView, b: ProfileGoalView) =>
          Number(b.primary) - Number(a.primary) ||
          GOAL_CODES.indexOf(a.code) - GOAL_CODES.indexOf(b.code),
      );
    return { hasPlayer: true, goals };
  });

export const saveMyGoalNote = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => {
    const i = (input ?? {}) as { code?: unknown; title?: unknown; note?: unknown };
    if (!isGoal(i.code)) throw new Error("INVALID_GOAL");
    const title = typeof i.title === "string" ? i.title.trim().slice(0, 80) : "";
    const note = typeof i.note === "string" ? i.note.trim().slice(0, 1200) : "";
    return { code: i.code, title: title || null, note };
  })
  .handler(async ({ context, data }): Promise<{ ok: boolean }> => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = context.supabase as any;
    const pid = await playerId(db, context.userId);
    if (!pid) return { ok: false };
    if (!data.note) {
      // Empty text = back to the default explanation.
      const { error } = await db
        .from("player_goal_notes")
        .delete()
        .eq("player_id", pid)
        .eq("goal_code", data.code);
      return { ok: !error };
    }
    const { error } = await db
      .from("player_goal_notes")
      .upsert(
        { player_id: pid, goal_code: data.code, title: data.title, note: data.note },
        { onConflict: "player_id,goal_code" },
      );
    return { ok: !error };
  });
