/**
 * CS2 PRO TIMES — Tactical Lab (T11) server functions. Everything runs with the CALLER's client:
 * RLS limits reads to members of the board's team and the RPCs check `edit_board`. Structural ops
 * go only through `apply_board_ops` (server seq + broadcast on the private channel).
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  BOARD_TOOLS,
  boardShapeSchema,
  type BoardShape,
  type ConfirmedOp,
} from "@/lib/team/boardModel";
import { teamErrorCode } from "@/lib/team/teamCore";
import type { TeamResult } from "@/lib/team/teamCore.functions";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

export const BOARD_KINDS = [
  "default",
  "execute",
  "retake",
  "anti_eco",
  "post_plant",
  "defense",
  "setup",
  "rotation",
  "free",
] as const;
export const BOARD_SIDES = ["ct", "t", "both"] as const;
const mapCode = z.string().regex(/^de_[a-z0-9]{2,20}$/);
const stepSchema = z
  .object({
    who: z.string().trim().max(40),
    action: z.string().trim().max(160),
    utility: z.string().trim().max(80),
    time: z.string().trim().max(20),
    note: z.string().trim().max(200),
  })
  .strict();
export type BoardStep = z.infer<typeof stepSchema>;

export interface BoardSummary {
  id: string;
  title: string;
  map: string;
  side: string;
  kind: string;
  version: number;
  updatedAt: string;
}
export interface BoardDetail extends BoardSummary {
  level: "default" | "lower";
  situation: string;
  steps: BoardStep[];
  lastSeq: number;
  shapes: Array<{ id: string; shape: BoardShape; seq: number }>;
  tombstones: Record<string, number>;
  canEdit: boolean;
  me: { nickname: string };
}

const summary = (b: Record<string, unknown>): BoardSummary => ({
  id: b["id"] as string,
  title: b["title"] as string,
  map: b["map"] as string,
  side: b["side"] as string,
  kind: b["kind"] as string,
  version: b["version"] as number,
  updatedAt: b["updated_at"] as string,
});

export const listBoards = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<BoardSummary[]> => {
    const { data } = await (context.supabase as Db)
      .from("team_boards")
      .select("id, title, map, side, kind, version, updated_at")
      .eq("archived", false)
      .order("updated_at", { ascending: false })
      .limit(200);
    return ((data ?? []) as Array<Record<string, unknown>>).map(summary);
  });

export const createBoard = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        title: z.string().trim().min(2).max(80),
        map: mapCode,
        side: z.enum(BOARD_SIDES),
        kind: z.enum(BOARD_KINDS),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ context, data }): Promise<TeamResult<{ id: string }>> => {
    const { data: id, error } = await (context.supabase as Db).rpc("create_team_board", {
      _title: data.title,
      _map: data.map,
      _side: data.side,
      _kind: data.kind,
    });
    return error
      ? { ok: false, error: teamErrorCode(error) }
      : { ok: true, data: { id: id as string } };
  });

export const getBoard = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ boardId: z.string().uuid() }).strict().parse(input),
  )
  .handler(async ({ context, data }): Promise<TeamResult<BoardDetail>> => {
    const db = context.supabase as Db;
    const { data: b } = await db
      .from("team_boards")
      .select("*")
      .eq("id", data.boardId)
      .maybeSingle();
    if (!b) return { ok: false, error: "TEAM_NOT_FOUND" };
    const [{ data: shapes }, { data: can }, { data: me }] = await Promise.all([
      db
        .from("team_board_shapes")
        .select("shape_id, shape, deleted, seq")
        .eq("board_id", data.boardId),
      db.rpc("team_can", { _team_id: b.team_id, _permission: "edit_board" }),
      db.from("player_profiles").select("nickname").eq("user_id", context.userId).maybeSingle(),
    ]);
    const rows = (shapes ?? []) as Array<Record<string, unknown>>;
    const steps = z.array(stepSchema).max(12).safeParse(b.steps);
    return {
      ok: true,
      data: {
        ...summary(b),
        level: b.level === "lower" ? "lower" : "default",
        situation: (b.situation as string) ?? "",
        steps: steps.success ? steps.data : [],
        lastSeq: Number(b.last_seq ?? 0),
        shapes: rows
          .filter((r) => !r["deleted"] && boardShapeSchema.safeParse(r["shape"]).success)
          .map((r) => ({
            id: r["shape_id"] as string,
            shape: r["shape"] as BoardShape,
            seq: Number(r["seq"]),
          })),
        tombstones: Object.fromEntries(
          rows.filter((r) => r["deleted"]).map((r) => [r["shape_id"] as string, Number(r["seq"])]),
        ),
        canEdit: can === true,
        me: { nickname: (me?.nickname as string | null) ?? "—" },
      },
    };
  });

export const boardOpsSince = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({ boardId: z.string().uuid(), seq: z.number().int().min(0) })
      .strict()
      .parse(input),
  )
  .handler(async ({ context, data }): Promise<ConfirmedOp[]> => {
    const { data: rows } = await (context.supabase as Db)
      .from("team_board_ops")
      .select("seq, client_op_id, op, shape_id, shape")
      .eq("board_id", data.boardId)
      .gt("seq", data.seq)
      .order("seq", { ascending: true })
      .limit(500);
    return ((rows ?? []) as Array<Record<string, unknown>>).map((r) => ({
      seq: Number(r["seq"]),
      client_op_id: r["client_op_id"] as string,
      op: r["op"] as ConfirmedOp["op"],
      shape_id: r["shape_id"] as string,
      shape: (r["shape"] as BoardShape | null) ?? null,
    }));
  });

const opSchema = z
  .object({
    client_op_id: z.string().regex(/^[A-Za-z0-9_-]{6,64}$/),
    op: z.enum(["add", "update", "delete"]),
    shape_id: z.string().regex(/^[A-Za-z0-9_-]{6,40}$/),
    shape: boardShapeSchema.nullable().optional(),
  })
  .strict()
  .refine((o) => o.op === "delete" || !!o.shape, "SHAPE_REQUIRED");

export const applyBoardOps = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({ boardId: z.string().uuid(), ops: z.array(opSchema).min(1).max(50) })
      .strict()
      .parse(input),
  )
  .handler(
    async ({
      context,
      data,
    }): Promise<
      TeamResult<Array<{ client_op_id: string; seq: number | null; status: string }>>
    > => {
      const { data: res, error } = await (context.supabase as Db).rpc("apply_board_ops", {
        _board_id: data.boardId,
        _ops: data.ops,
      });
      return error
        ? { ok: false, error: teamErrorCode(error) }
        : { ok: true, data: (res ?? []) as never };
    },
  );

export const updateBoard = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        boardId: z.string().uuid(),
        meta: z
          .object({
            title: z.string().trim().min(2).max(80).optional(),
            side: z.enum(BOARD_SIDES).optional(),
            kind: z.enum(BOARD_KINDS).optional(),
            level: z.enum(["default", "lower"]).optional(),
            situation: z.string().trim().max(200).optional(),
            steps: z.array(stepSchema).max(12).optional(),
            archived: z.boolean().optional(),
          })
          .strict(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ context, data }): Promise<TeamResult<null>> => {
    const { error } = await (context.supabase as Db).rpc("update_team_board", {
      _board_id: data.boardId,
      _meta: data.meta,
    });
    return error ? { ok: false, error: teamErrorCode(error) } : { ok: true, data: null };
  });

export const saveBoardVersion = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ boardId: z.string().uuid() }).strict().parse(input),
  )
  .handler(async ({ context, data }): Promise<TeamResult<{ version: number }>> => {
    const { data: v, error } = await (context.supabase as Db).rpc("save_team_board_version", {
      _board_id: data.boardId,
    });
    return error
      ? { ok: false, error: teamErrorCode(error) }
      : { ok: true, data: { version: v as number } };
  });

export { BOARD_TOOLS };
