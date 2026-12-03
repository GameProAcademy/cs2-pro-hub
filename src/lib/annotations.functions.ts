/**
 * VGL 7.0 — Tactical Drawing persistence. Every call runs with the CALLER's own Supabase client:
 * RLS on `tactical_annotations` allows only his own rows, only on matches he owns
 * (`owns_canonical_match`) and only linked to his own moments. No service role is used here.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { ANNOTATION_SCHEMA_VERSION, shapesSchema, type Shape } from "@/lib/annotations/shapes";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

export interface TacticalAnnotation {
  id: string;
  matchId: string;
  momentId: string | null;
  map: string;
  level: "default" | "lower";
  round: number;
  tick: number | null;
  title: string;
  shapes: Shape[];
  updatedAt: string;
}

const listInput = z
  .object({ matchId: z.string().uuid(), round: z.number().int().min(0).max(99).optional() })
  .strict();

function toView(r: Record<string, unknown>): TacticalAnnotation | null {
  const shapes = shapesSchema.safeParse(r["shapes"]);
  if (!shapes.success) return null; // a malformed row is never rendered
  return {
    id: r["id"] as string,
    matchId: r["match_id"] as string,
    momentId: (r["moment_id"] as string | null) ?? null,
    map: r["map"] as string,
    level: r["level"] === "lower" ? "lower" : "default",
    round: r["round_number"] as number,
    tick: (r["tick"] as number | null) ?? null,
    title: (r["title"] as string) ?? "",
    shapes: shapes.data,
    updatedAt: r["updated_at"] as string,
  };
}

export const listTacticalAnnotations = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => listInput.parse(input))
  .handler(async ({ context, data }): Promise<TacticalAnnotation[]> => {
    const db = context.supabase as Db;
    let q = db
      .from("tactical_annotations")
      .select("id, match_id, moment_id, map, level, round_number, tick, title, shapes, updated_at")
      .eq("user_id", context.userId)
      .eq("match_id", data.matchId)
      .order("updated_at", { ascending: false })
      .limit(50);
    if (data.round !== undefined) q = q.eq("round_number", data.round);
    const { data: rows, error } = await q;
    if (error) throw new Error(`ANNOTATIONS_READ_FAILED:${error.code ?? "unknown"}`);
    return ((rows ?? []) as Array<Record<string, unknown>>)
      .map(toView)
      .filter((v): v is TacticalAnnotation => v !== null);
  });

const saveInput = z
  .object({
    id: z.string().uuid().optional(),
    matchId: z.string().uuid(),
    momentId: z.string().uuid().nullable().optional(),
    map: z.string().regex(/^[a-z0-9_]{1,40}$/),
    level: z.enum(["default", "lower"]),
    round: z.number().int().min(0).max(99),
    tick: z.number().int().min(0).nullable(),
    title: z.string().trim().max(120),
    shapes: shapesSchema,
  })
  .strict();

export type SaveAnnotationResult =
  { ok: true; id: string } | { ok: false; reason: "REFUSED" | "INVALID" };

export const saveTacticalAnnotation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => saveInput.parse(input))
  .handler(async ({ context, data }): Promise<SaveAnnotationResult> => {
    const db = context.supabase as Db;
    if (JSON.stringify(data.shapes).length > 60_000) return { ok: false, reason: "INVALID" };
    const row = {
      match_id: data.matchId,
      moment_id: data.momentId ?? null,
      map: data.map,
      level: data.level,
      round_number: data.round,
      tick: data.tick,
      title: data.title,
      shapes: data.shapes,
      schema_version: ANNOTATION_SCHEMA_VERSION,
      updated_at: new Date().toISOString(),
    };
    const res = data.id
      ? await db
          .from("tactical_annotations")
          .update(row)
          .eq("id", data.id)
          .eq("user_id", context.userId)
          .select("id")
          .maybeSingle()
      : await db.from("tactical_annotations").insert(row).select("id").maybeSingle();
    // RLS refusals (foreign match / moment) surface as an error or an empty result.
    if (res.error || !res.data) return { ok: false, reason: "REFUSED" };
    return { ok: true, id: res.data.id as string };
  });

export const deleteTacticalAnnotation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid() }).strict().parse(input))
  .handler(async ({ context, data }): Promise<{ ok: boolean }> => {
    const db = context.supabase as Db;
    const { error } = await db
      .from("tactical_annotations")
      .delete()
      .eq("id", data.id)
      .eq("user_id", context.userId);
    return { ok: !error };
  });
