/**
 * CS2 PRO TIMES — Assistente Técnico (ex-Team Coach, T13; Missão 3 1.4). Members of an active team ask questions about THEIR team.
 * Isolated module: own prompt (`team-coach-v1`), own context (team aggregates, findings, open
 * actions, playbook titles — never a member's private raw history), own hourly limit per team.
 * Reuses the OpenRouter call of the AI Coach provider WITHOUT fallback (AI_FALLBACK_PROVIDER forced
 * to "none" for this call) and without touching the individual coach prompt or context.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireActiveAccount } from "@/lib/security/requireActiveAccount";
import {
  TEAM_COACH_HOURLY_LIMIT,
  TEAM_COACH_MAX_QUESTION,
  teamCoachContext,
  teamCoachSystemPrompt,
} from "@/lib/team/coach/teamCoachPrompt";
import type { TeamResult } from "@/lib/team/teamCore.functions";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

const LOCALES = ["pt-BR", "pt-PT", "en", "es", "fr"] as const;

/** Missão 3 (1.4): how many past messages of the member's own history go to the model. */
const HISTORY_TO_MODEL = 6;
const HISTORY_PAGE = 60;

export type TeamAssistantMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
};

async function teamContext(db: Db, teamId: string): Promise<string> {
  const [{ buildTeamStats }, { buildTeamReview }] = await Promise.all([
    import("@/lib/team/teamAnalytics.functions"),
    import("@/lib/team/teamReview.functions"),
  ]);
  const [stats, review, boards] = await Promise.all([
    buildTeamStats(db, teamId).catch(() => null),
    buildTeamReview(db, teamId).catch(() => null),
    db.from("team_boards").select("title, map, side, kind").eq("archived", false).limit(20),
  ]);
  const openActions = review?.ok
    ? review.data.sessions.flatMap((s) =>
        s.actions.filter((a) => a.status === "open").map((a) => a.text),
      )
    : [];
  return teamCoachContext({
    stats: stats?.ok ? stats.data : null,
    findings: review?.ok ? review.data.findings : null,
    openActions,
    playbook:
      ((boards.data ?? []) as Array<{
        title: string;
        map: string;
        side: string;
        kind: string;
      }>) ?? [],
  });
}

/** The caller's own conversation with the Team Assistant (never another member's). */
export const getTeamAssistantHistory = createServerFn({ method: "GET" })
  .middleware([requireActiveAccount])
  .handler(async ({ context }): Promise<TeamResult<{ messages: TeamAssistantMessage[] }>> => {
    const db = context.supabase as Db;
    const { data: teamId } = await db.rpc("my_active_team");
    if (!teamId) return { ok: false, error: "TEAM_FORBIDDEN" };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await (supabaseAdmin as Db)
      .from("team_assistant_messages")
      .select("id, role, content, created_at, status")
      .eq("team_id", teamId)
      .eq("user_id", context.userId)
      .eq("status", "done")
      .order("created_at", { ascending: false })
      .limit(HISTORY_PAGE);
    const rows = (
      (data ?? []) as Array<{
        id: string;
        role: "user" | "assistant";
        content: string;
        created_at: string;
      }>
    )
      .reverse()
      .map((r) => ({ id: r.id, role: r.role, content: r.content, createdAt: r.created_at }));
    return { ok: true, data: { messages: rows } };
  });

/**
 * One question to the Team Assistant. The server owns the conversation: the history sent to the
 * model is read from the member's own stored messages (never from the client), the request id
 * makes a retry idempotent (an answered request is replayed, not re-billed) and a second question
 * while one is in flight is refused (TEAM_ASSISTANT_BUSY) — under a database lock, so two tabs or
 * a double Enter cannot run two generations.
 */
export const askTeamAssistant = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) =>
    z
      .object({
        question: z.string().trim().min(3).max(TEAM_COACH_MAX_QUESTION),
        locale: z.enum(LOCALES),
        requestId: z.string().uuid(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ context, data }): Promise<TeamResult<{ answer: string; replay: boolean }>> => {
    const db = context.supabase as Db;
    const { data: teamId } = await db.rpc("my_active_team");
    if (!teamId) return { ok: false, error: "TEAM_FORBIDDEN" };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin as Db;
    const { data: begin, error: beginError } = await admin.rpc("team_assistant_begin", {
      _team_id: teamId,
      _user_id: context.userId,
      _request_id: data.requestId,
      _question: data.question,
      _limit: TEAM_COACH_HOURLY_LIMIT,
    });
    if (beginError) return { ok: false, error: "TEAM_COACH_UNAVAILABLE" };
    const state = (begin as { state?: string; answer?: string } | null)?.state;
    if (state === "replay")
      return {
        ok: true,
        data: { answer: String((begin as { answer: string }).answer), replay: true },
      };
    if (state === "busy") return { ok: false, error: "TEAM_ASSISTANT_BUSY" };
    if (state === "limit") return { ok: false, error: "TEAM_COACH_LIMIT" };
    if (state !== "go") return { ok: false, error: "TEAM_FORBIDDEN" };

    const finish = (answer: string) =>
      admin.rpc("team_assistant_finish", {
        _team_id: teamId,
        _user_id: context.userId,
        _request_id: data.requestId,
        _answer: answer,
      });
    try {
      const [ctx, past] = await Promise.all([
        teamContext(db, teamId as string),
        admin
          .from("team_assistant_messages")
          .select("role, content")
          .eq("team_id", teamId)
          .eq("user_id", context.userId)
          .eq("status", "done")
          .order("created_at", { ascending: false })
          .limit(HISTORY_TO_MODEL),
      ]);
      const history = ((past.data ?? []) as Array<{ role: "user" | "assistant"; content: string }>)
        .reverse()
        .map((m) => ({ role: m.role, content: m.content.slice(0, 4000) }));
      const { completeCoach, sharedCoachCircuit } =
        await import("@/lib/coach/coachProvider.server");
      const out = await completeCoach(
        [
          { role: "system", content: `${teamCoachSystemPrompt(data.locale)}\n\n${ctx}` },
          ...history,
          { role: "user", content: data.question },
        ],
        {
          // Hidden reasoning shares this budget (Claude Haiku 5.5 thinks by default): 900 could
          // end before any text. The stored answer is still capped below.
          maxTokens: 2500,
          correlationId: data.requestId,
          // Same chain as the player Coach (owner decision 2026-12-21): Anthropic → OpenRouter.
          circuit: sharedCoachCircuit,
        },
      );
      const answer = (out.content ?? "").trim().slice(0, 6000);
      await finish(answer);
      return answer
        ? { ok: true, data: { answer, replay: false } }
        : { ok: false, error: "TEAM_COACH_UNAVAILABLE" };
    } catch {
      await finish("").catch(() => undefined);
      return { ok: false, error: "TEAM_COACH_UNAVAILABLE" };
    }
  });
