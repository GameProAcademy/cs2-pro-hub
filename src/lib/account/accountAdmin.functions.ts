/**
 * Missão 3 (Frente 2) — admin master actions on the account lifecycle. Every RPC re-checks
 * is_admin_master(auth.uid()) in the database; resolveAdmin checks again here.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireActiveAccount } from "@/lib/security/requireActiveAccount";
import { resolveAdmin, type Ctx } from "@/lib/admin.functions";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;
const uid = z.string().uuid();

const rpcOrThrow = async (db: Db, fn: string, args?: Record<string, unknown>) => {
  const { data, error } = await db.rpc(fn, args ?? {});
  if (error) {
    const m = String(error.message ?? "");
    const code = m.match(/ADMIN_[A-Z_]+(:[A-Z_,]+)?/)?.[0] ?? "ADMIN_OPERATION_FAILED";
    throw new Error(code);
  }
  return data;
};

export interface AccountNetwork {
  createdIp: string | null;
  createdIpAt: string | null;
  lastIp: string | null;
  lastIpAt: string | null;
}

export const adminGetAccountNetwork = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .inputValidator((i: unknown) => z.object({ userId: uid }).strict().parse(i))
  .handler(async ({ context, data }): Promise<AccountNetwork> => {
    await resolveAdmin(context as unknown as Ctx);
    return (await rpcOrThrow(context.supabase, "admin_account_network", {
      _user_id: data.userId,
    })) as AccountNetwork;
  });

export const adminGetAccountLifecycle = createServerFn({ method: "GET" })
  .middleware([requireActiveAccount])
  .inputValidator((i: unknown) => z.object({ userId: uid }).strict().parse(i))
  .handler(async ({ context, data }) => {
    await resolveAdmin(context as unknown as Ctx);
    return ((await rpcOrThrow(context.supabase, "admin_account_lifecycle", {
      _user_id: data.userId,
    })) ?? null) as {
      reason: "admin" | "inactivity" | "ban" | "user" | null;
      deactivatedAt: string | null;
      warnedAt: string | null;
      reactivatedAt: string | null;
    } | null;
  });

export const adminBanAccount = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .inputValidator((i: unknown) =>
    z
      .object({
        userId: uid,
        kind: z.enum(["email", "ip", "combined"]),
        reason: z.string().trim().min(3).max(500),
        days: z.number().int().min(0).max(3650),
      })
      .strict()
      .parse(i),
  )
  .handler(async ({ context, data }): Promise<{ id: string }> => {
    await resolveAdmin(context as unknown as Ctx);
    const id = (await rpcOrThrow(context.supabase, "admin_ban_account", {
      _user_id: data.userId,
      _kind: data.kind,
      _reason: data.reason,
      _days: data.days,
    })) as string;
    // auth-level: the account can no longer sign in or refresh its session
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await (supabaseAdmin as Db).auth.admin
      .updateUserById(data.userId, { ban_duration: "876000h" })
      .catch(() => null);
    return { id };
  });

export const adminRevokeBan = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .inputValidator((i: unknown) =>
    z
      .object({ banId: uid, reason: z.string().trim().min(3).max(500) })
      .strict()
      .parse(i),
  )
  .handler(async ({ context, data }): Promise<{ ok: true }> => {
    await resolveAdmin(context as unknown as Ctx);
    await rpcOrThrow(context.supabase, "admin_revoke_ban", {
      _ban_id: data.banId,
      _reason: data.reason,
    });
    return { ok: true };
  });

export interface BanView {
  id: string;
  kind: "email" | "ip" | "combined";
  reason: string;
  createdAt: string;
  expiresAt: string | null;
  revokedAt: string | null;
  revokeReason: string | null;
  active: boolean;
  sourceNickname: string | null;
}

export const adminListBans = createServerFn({ method: "GET" })
  .middleware([requireActiveAccount])
  .handler(async ({ context }): Promise<BanView[]> => {
    await resolveAdmin(context as unknown as Ctx);
    return ((await rpcOrThrow(context.supabase, "admin_list_bans")) ?? []) as BanView[];
  });

export interface DeletionImpact {
  blockers: string[];
  mode: "erase" | "anonymize";
  immutableEvidence: number;
  uploads: number;
  matches: number;
  sharedMatchesPreserved: number;
  coachConversations: number;
  teamMemberships: number;
}

export const adminAccountDeletionImpact = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .inputValidator((i: unknown) => z.object({ userId: uid }).strict().parse(i))
  .handler(async ({ context, data }): Promise<DeletionImpact> => {
    await resolveAdmin(context as unknown as Ctx);
    return (await rpcOrThrow(context.supabase, "admin_account_deletion_impact", {
      _user_id: data.userId,
    })) as DeletionImpact;
  });

export const adminRequestAccountDeletion = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .inputValidator((i: unknown) =>
    z
      .object({
        userId: uid,
        confirmEmail: z.string().trim().min(3).max(320),
        reason: z.string().trim().min(3).max(500),
      })
      .strict()
      .parse(i),
  )
  .handler(async ({ context, data }): Promise<{ jobId: string; state: string }> => {
    const session = await resolveAdmin(context as unknown as Ctx);
    if (session.userId === data.userId) throw new Error("ADMIN_SELF_DELETE");
    const jobId = (await rpcOrThrow(context.supabase, "admin_request_account_deletion", {
      _user_id: data.userId,
      _confirm_email: data.confirmEmail,
      _reason: data.reason,
    })) as string;
    // asynchronous job: started now, finished/retried by the lifecycle cron if needed
    const { runAccountDeletionJob } = await import("@/lib/account/accountDeletion.server");
    const state = await runAccountDeletionJob(jobId).catch(() => "retry" as const);
    return { jobId, state };
  });

export const adminListDeletedAccounts = createServerFn({ method: "GET" })
  .middleware([requireActiveAccount])
  .handler(async ({ context }) => {
    await resolveAdmin(context as unknown as Ctx);
    return (await rpcOrThrow(context.supabase, "admin_list_deleted_accounts")) as {
      deleted: Array<{
        ref: string;
        mode: string;
        reason: string;
        deletedAt: string;
        summary: Record<string, number>;
      }>;
      jobs: Array<{
        id: string;
        state: string;
        step: string | null;
        mode: string;
        error: string | null;
        createdAt: string;
      }>;
    };
  });
