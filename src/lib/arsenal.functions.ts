/**
 * VGL 6.0 — Arsenal server functions (owner only, under the caller's session; RLS applies).
 * Aggregation runs in the browser over the compact rows so every filter is instant.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { loadArsenalPayload, type ArsenalPayload } from "@/lib/arsenal/transport";

export const getMyArsenal = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<ArsenalPayload> => {
    const payload = await loadArsenalPayload(context.supabase, context.userId);
    return payload ?? { metas: [], k: [], u: [], importedMatches: 0, capped: 0 };
  });

const matchInput = z.object({ matchId: z.string().uuid() }).strict();

export const getMatchArsenal = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => matchInput.parse(input))
  .handler(async ({ context, data }): Promise<ArsenalPayload | null> =>
    loadArsenalPayload(context.supabase, context.userId, data.matchId),
  );
