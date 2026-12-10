/**
 * CS2 PRO TIMES — Tactical Lab (T11) server functions. Everything runs with the CALLER's client:
 * RLS limits reads to members of the board's team and the RPCs check `edit_board`. Structural ops
 * go only through `apply_board_ops` (server seq + broadcast on the private channel).
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireActiveAccount } from "@/lib/security/requireActiveAccount";
import {
  BOARD_TOOLS,
  boardShapeSchema,
  type BoardShape,
  type ConfirmedOp,
} from "@/lib/team/boardModel";
import { playerLabel, teamErrorCode } from "@/lib/team/teamCore";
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
  .middleware([requireActiveAccount])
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
  .middleware([requireActiveAccount])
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
  .middleware([requireActiveAccount])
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
      db
        .from("player_profiles")
        .select("nickname, public_id")
        .eq("user_id", context.userId)
        .maybeSingle(),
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
        me: {
          nickname: playerLabel(me?.nickname as string | null, me?.public_id as string | null),
        },
      },
    };
  });

export const boardOpsSince = createServerFn({ method: "GET" })
  .middleware([requireActiveAccount])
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
  .middleware([requireActiveAccount])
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
  .middleware([requireActiveAccount])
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
  .middleware([requireActiveAccount])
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

// ─────────────────────────────── board ↔ match link (Times hardening) ──────────────────────────

/** The team match a board is attached to (own team's match only; no ids of players). */
export interface BoardLink {
  matchId: string;
  round: number | null;
  map: string | null;
  playedAt: string | null;
  rounds: number;
}
export interface LinkableMatch {
  matchId: string;
  map: string | null;
  playedAt: string | null;
  rounds: number;
}

/** Reads the board through the caller's RLS first: a board he cannot see returns nothing. */
async function visibleBoard(db: Db, boardId: string) {
  const { data } = await db
    .from("team_boards")
    .select("id, team_id, map, source_match_id, source_round")
    .eq("id", boardId)
    .maybeSingle();
  return (data as Record<string, unknown> | null) ?? null;
}

async function matchFacts(ids: string[]) {
  if (!ids.length)
    return new Map<string, { map: string | null; playedAt: string | null; rounds: number }>();
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const admin = supabaseAdmin as Db;
  const [{ data: ms }, { data: rs }] = await Promise.all([
    admin.from("matches").select("id, map, played_at, match_date").in("id", ids),
    admin.from("match_rounds").select("match_id, round_number").in("match_id", ids),
  ]);
  const count = new Map<string, number>();
  for (const r of (rs ?? []) as Array<Record<string, unknown>>) {
    const k = r["match_id"] as string;
    count.set(k, Math.max(count.get(k) ?? 0, Number(r["round_number"] ?? 0)));
  }
  return new Map(
    ((ms ?? []) as Array<Record<string, unknown>>).map((m) => [
      m["id"] as string,
      {
        map: (m["map"] as string | null) ?? null,
        playedAt: ((m["played_at"] ?? m["match_date"]) as string | null) ?? null,
        rounds: count.get(m["id"] as string) ?? 0,
      },
    ]),
  );
}

export const getBoardLink = createServerFn({ method: "GET" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) =>
    z.object({ boardId: z.string().uuid() }).strict().parse(input),
  )
  .handler(async ({ context, data }): Promise<TeamResult<BoardLink | null>> => {
    const b = await visibleBoard(context.supabase as Db, data.boardId);
    if (!b) return { ok: false, error: "TEAM_NOT_FOUND" };
    const matchId = (b["source_match_id"] as string | null) ?? null;
    if (!matchId) return { ok: true, data: null };
    const f = (await matchFacts([matchId])).get(matchId);
    return {
      ok: true,
      data: {
        matchId,
        round: (b["source_round"] as number | null) ?? null,
        map: f?.map ?? null,
        playedAt: f?.playedAt ?? null,
        rounds: f?.rounds ?? 0,
      },
    };
  });

/** The team's own matches on the board's map (what `link_team_board` accepts). */
export const listLinkableMatches = createServerFn({ method: "GET" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) =>
    z.object({ boardId: z.string().uuid() }).strict().parse(input),
  )
  .handler(async ({ context, data }): Promise<TeamResult<LinkableMatch[]>> => {
    const db = context.supabase as Db;
    const b = await visibleBoard(db, data.boardId);
    if (!b) return { ok: false, error: "TEAM_NOT_FOUND" };
    const { data: tms } = await db
      .from("team_matches")
      .select("match_id")
      .eq("team_id", b["team_id"] as string)
      .limit(200);
    const ids = ((tms ?? []) as Array<Record<string, unknown>>).map((r) => r["match_id"] as string);
    const facts = await matchFacts(ids);
    const norm = (m: string | null) => (m ?? "").toLowerCase().replace(/^de_/, "");
    const boardMap = norm(b["map"] as string);
    return {
      ok: true,
      data: ids
        .map((id) => ({
          matchId: id,
          ...(facts.get(id) ?? { map: null, playedAt: null, rounds: 0 }),
        }))
        .filter((m) => norm(m.map) === boardMap)
        .sort((x, y) => (y.playedAt ?? "").localeCompare(x.playedAt ?? "")),
    };
  });

export const linkBoardToMatch = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) =>
    z
      .object({
        boardId: z.string().uuid(),
        matchId: z.string().uuid().nullable(),
        round: z.number().int().min(1).max(60).nullable(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ context, data }): Promise<TeamResult<null>> => {
    const { error } = await (context.supabase as Db).rpc("link_team_board", {
      _board_id: data.boardId,
      _match_id: data.matchId,
      _round: data.matchId ? data.round : null,
    });
    return error ? { ok: false, error: teamErrorCode(error) } : { ok: true, data: null };
  });

export { BOARD_TOOLS };
