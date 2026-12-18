/**
 * CS2 PRO TIMES — T2 invites. Public id (in-app), e-mail and link/WhatsApp (token).
 *
 * Tokens: 32 random bytes generated HERE (server), sent only inside the link; the database keeps
 * sha256(token) only. The invitee's e-mail address is never stored (sha256 of the normalised
 * address, for de-duplication). Responses are identical whether or not the address has an account.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireActiveAccount } from "@/lib/security/requireActiveAccount";
import { EMAIL_LOCALES } from "@/lib/email/email.locale";
import { teamErrorCode, TEAM_CONSENT_VERSION, type TeamErrorCode } from "@/lib/team/teamCore";
import type { TeamResult } from "@/lib/team/teamCore.functions";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

const ORIGIN = "https://gamepro.network";
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

async function sha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function newToken(): string {
  const raw = crypto.getRandomValues(new Uint8Array(32));
  let s = "";
  for (const b of raw) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function inviteUrl(token: string): string {
  return `${ORIGIN}/team/invite/${token}`;
}

const role = z.enum(["player", "coach"]);
const teamId = z.string().uuid();

export const lookupPlayerByPublicId = createServerFn({ method: "GET" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) =>
    z
      .object({
        publicId: z
          .string()
          .trim()
          .regex(/^[A-Za-z0-9]{6}$/),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ context, data }): Promise<{ nickname: string } | null> => {
    const { data: rows } = await (context.supabase as Db).rpc("team_lookup_player", {
      _public_id: data.publicId,
    });
    const row = Array.isArray(rows) ? rows[0] : rows;
    return row?.nickname ? { nickname: row.nickname as string } : null;
  });

export const inviteByPublicId = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) =>
    z
      .object({
        teamId,
        publicId: z
          .string()
          .trim()
          .regex(/^[A-Za-z0-9]{6}$/),
        role,
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ context, data }): Promise<TeamResult<{ id: string }>> => {
    const db = context.supabase as Db;
    const { data: id, error } = await db.rpc("invite_to_team_by_public_id", {
      _team_id: data.teamId,
      _public_id: data.publicId,
      _role: data.role,
    });
    if (error) return { ok: false, error: teamErrorCode(error) };
    // in-app notice to the invited player (server-side; the target id never reaches the client)
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const admin = supabaseAdmin as Db;
      const [{ data: inv }, { data: team }] = await Promise.all([
        admin.from("team_invites").select("target_user_id").eq("id", id).maybeSingle(),
        admin.from("teams").select("name").eq("id", data.teamId).maybeSingle(),
      ]);
      if (inv?.target_user_id && team?.name) {
        await admin.rpc("notification_ingest", {
          p_user_id: inv.target_user_id,
          p_events: [
            {
              type: "team_invite_received",
              version: 1,
              category: "operational",
              occurred_at: new Date().toISOString(),
              source: "team",
              source_ref: String(id).slice(0, 80),
              payload: {},
              idempotency_key: `team:invite:${String(id)}`,
              link: "/team/invites",
              params: { team: team.name as string, reason: "" },
            },
          ],
        });
      }
    } catch {
      /* best effort: the invite exists and is visible in /team/invites */
    }
    return { ok: true, data: { id: id as string } };
  });

/** Link (for WhatsApp or copy) — returns the URL once; it is never retrievable again. */
export const createInviteLink = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) => z.object({ teamId, role }).strict().parse(input))
  .handler(async ({ context, data }): Promise<TeamResult<{ url: string }>> => {
    const token = newToken();
    const { error } = await (context.supabase as Db).rpc("create_team_invite_token", {
      _team_id: data.teamId,
      _channel: "link",
      _token_hash: await sha256Hex(token),
      _email_hash: null,
      _role: data.role,
    });
    if (error) return { ok: false, error: teamErrorCode(error) };
    return { ok: true, data: { url: inviteUrl(token) } };
  });

export const inviteByEmail = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) =>
    z
      .object({
        teamId,
        email: z.string().trim().toLowerCase().email().max(254),
        role,
        locale: z.enum(EMAIL_LOCALES),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ context, data }): Promise<TeamResult<{ sent: boolean }>> => {
    const token = newToken();
    const db = context.supabase as Db;
    const { data: inviteId, error } = await db.rpc("create_team_invite_token", {
      _team_id: data.teamId,
      _channel: "email",
      _token_hash: await sha256Hex(token),
      _email_hash: await sha256Hex(data.email),
      _role: data.role,
    });
    if (error) return { ok: false, error: teamErrorCode(error) };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin as Db;
    const [{ data: team }, { data: me }] = await Promise.all([
      admin.from("teams").select("name").eq("id", data.teamId).maybeSingle(),
      admin.from("player_profiles").select("nickname").eq("user_id", context.userId).maybeSingle(),
    ]);
    const { renderTeamInviteEmail } = await import("@/lib/email/team.templates");
    const { sendTransactionalEmail } = await import("@/lib/email/email.dispatch.server");
    const mail = renderTeamInviteEmail({
      locale: data.locale,
      teamName: (team?.name as string) ?? "CS2 INSIGHTS",
      inviterName: (me?.nickname as string | null) ?? null,
      role: data.role,
      link: inviteUrl(token),
    });
    const outcome = await sendTransactionalEmail({
      to: data.email,
      subject: mail.subject,
      html: mail.html,
      text: mail.text,
      kind: "team_notice",
      locale: data.locale,
      userId: context.userId,
      idempotencyKey: `team_invite:${String(inviteId)}`,
    });
    // same answer whether or not the address belongs to an account
    return { ok: true, data: { sent: outcome.status === "accepted" } };
  });

export interface TeamInviteRow {
  id: string;
  channel: "public_id" | "email" | "link";
  role: "player" | "coach";
  status: "pending" | "accepted" | "declined" | "revoked" | "expired";
  targetNickname: string | null;
  createdAt: string;
  expiresAt: string;
}

/** Invites of the team (owner / members with `invite`). */
export const listTeamInvites = createServerFn({ method: "GET" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) => z.object({ teamId }).strict().parse(input))
  .handler(async ({ context, data }): Promise<TeamResult<TeamInviteRow[]>> => {
    const db = context.supabase as Db;
    const { data: can } = await db.rpc("team_can", {
      _team_id: data.teamId,
      _permission: "invite",
    });
    if (can !== true) return { ok: false, error: "TEAM_FORBIDDEN" };
    const { data: rows, error } = await db
      .from("team_invites")
      .select("id, channel, intended_role, status, target_user_id, created_at, expires_at")
      .eq("team_id", data.teamId)
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) return { ok: false, error: "TEAM_UNKNOWN" };
    const targets = (rows ?? [])
      .map((r: Record<string, unknown>) => r["target_user_id"] as string | null)
      .filter(Boolean) as string[];
    let names = new Map<string, string | null>();
    if (targets.length) {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: profiles } = await (supabaseAdmin as Db)
        .from("player_profiles")
        .select("user_id, nickname")
        .in("user_id", targets);
      names = new Map(
        ((profiles ?? []) as Array<{ user_id: string; nickname: string | null }>).map((p) => [
          p.user_id,
          p.nickname,
        ]),
      );
    }
    const now = Date.now();
    return {
      ok: true,
      data: (rows ?? []).map((r: Record<string, unknown>) => ({
        id: r["id"] as string,
        channel: r["channel"] as TeamInviteRow["channel"],
        role: r["intended_role"] as TeamInviteRow["role"],
        status:
          r["status"] === "pending" && Date.parse(r["expires_at"] as string) <= now
            ? "expired"
            : (r["status"] as TeamInviteRow["status"]),
        targetNickname: r["target_user_id"]
          ? (names.get(r["target_user_id"] as string) ?? null)
          : null,
        createdAt: r["created_at"] as string,
        expiresAt: r["expires_at"] as string,
      })),
    };
  });

export interface MyInviteRow {
  id: string;
  teamName: string;
  teamTag: string | null;
  role: "player" | "coach";
  expiresAt: string;
}

/** Invites addressed to the caller (public id channel). */
export const listMyInvites = createServerFn({ method: "GET" })
  .middleware([requireActiveAccount])
  .handler(async ({ context }): Promise<MyInviteRow[]> => {
    const db = context.supabase as Db;
    const { data: rows } = await db
      .from("team_invites")
      .select("id, team_id, intended_role, expires_at")
      .eq("target_user_id", context.userId)
      .eq("status", "pending")
      .gt("expires_at", new Date().toISOString())
      .order("created_at", { ascending: false });
    if (!rows?.length) return [];
    // the invitee is not a member yet: team name/tag read server-side for these invites only
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: teams } = await (supabaseAdmin as Db)
      .from("teams")
      .select("id, name, tag")
      .in(
        "id",
        rows.map((r: Record<string, unknown>) => r["team_id"]),
      );
    const byId = new Map(
      ((teams ?? []) as Array<{ id: string; name: string; tag: string | null }>).map((t) => [
        t.id,
        t,
      ]),
    );
    return rows.map((r: Record<string, unknown>) => ({
      id: r["id"] as string,
      teamName: byId.get(r["team_id"] as string)?.name ?? "—",
      teamTag: byId.get(r["team_id"] as string)?.tag ?? null,
      role: r["intended_role"] as MyInviteRow["role"],
      expiresAt: r["expires_at"] as string,
    }));
  });

export const acceptInvite = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) =>
    z
      .object({ inviteId: z.string().uuid(), consentVersion: z.literal(TEAM_CONSENT_VERSION) })
      .strict()
      .parse(input),
  )
  .handler(async ({ context, data }): Promise<TeamResult<{ teamId: string }>> => {
    const { data: id, error } = await (context.supabase as Db).rpc("accept_team_invite", {
      _invite_id: data.inviteId,
      _consent_version: data.consentVersion,
    });
    return error ? { ok: false, error: teamErrorCode(error) } : { ok: true, data: { teamId: id } };
  });

export const acceptInviteToken = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) =>
    z
      .object({
        token: z.string().regex(TOKEN_RE),
        consentVersion: z.literal(TEAM_CONSENT_VERSION),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ context, data }): Promise<TeamResult<{ teamId: string }>> => {
    const { data: id, error } = await (context.supabase as Db).rpc("accept_team_invite_token", {
      _token_hash: await sha256Hex(data.token),
      _consent_version: data.consentVersion,
    });
    return error ? { ok: false, error: teamErrorCode(error) } : { ok: true, data: { teamId: id } };
  });

export const declineInvite = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) =>
    z.object({ inviteId: z.string().uuid() }).strict().parse(input),
  )
  .handler(async ({ context, data }): Promise<TeamResult<null>> => {
    const { error } = await (context.supabase as Db).rpc("decline_team_invite", {
      _invite_id: data.inviteId,
    });
    return error ? { ok: false, error: teamErrorCode(error) } : { ok: true, data: null };
  });

export const revokeInvite = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) =>
    z.object({ inviteId: z.string().uuid() }).strict().parse(input),
  )
  .handler(async ({ context, data }): Promise<TeamResult<null>> => {
    const { error } = await (context.supabase as Db).rpc("revoke_team_invite", {
      _invite_id: data.inviteId,
    });
    return error ? { ok: false, error: teamErrorCode(error) } : { ok: true, data: null };
  });

export interface InvitePreview {
  state: "OK" | "INVALID" | "EXPIRED" | "USED" | "TEAM_INACTIVE";
  teamName: string | null;
  teamTag: string | null;
  role: "player" | "coach" | null;
}

/**
 * Public preview for `/team/invite/$token` (no login needed): team name, tag and role only.
 * The token is a 256-bit secret, so the preview leaks nothing beyond what its holder was sent.
 */
export const getInvitePreview = createServerFn({ method: "GET" })
  .inputValidator((input: unknown) =>
    z
      .object({ token: z.string().max(64) })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }): Promise<InvitePreview> => {
    const none: InvitePreview = { state: "INVALID", teamName: null, teamTag: null, role: null };
    if (!TOKEN_RE.test(data.token)) return none;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: rows } = await (supabaseAdmin as Db).rpc("team_invite_preview", {
      _token_hash: await sha256Hex(data.token),
    });
    const r = (Array.isArray(rows) ? rows[0] : rows) as Record<string, unknown> | undefined;
    if (!r) return none;
    const state: InvitePreview["state"] = !r["team_active"]
      ? "TEAM_INACTIVE"
      : r["status"] !== "pending"
        ? "USED"
        : r["expired"]
          ? "EXPIRED"
          : "OK";
    return {
      state,
      teamName: (r["team_name"] as string) ?? null,
      teamTag: (r["team_tag"] as string | null) ?? null,
      role: (r["intended_role"] as InvitePreview["role"]) ?? null,
    };
  });

export type { TeamErrorCode };
