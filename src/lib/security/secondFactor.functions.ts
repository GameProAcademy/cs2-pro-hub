/**
 * Advanced Defense §1.2 — OPTIONAL two-step verification by e-mail code (server functions).
 *
 * Identity comes only from the verified access token (`sub`, `session_id`): no user id, session
 * id or e-mail address is ever accepted from the browser. The code is generated here with a
 * CSPRNG, e-mailed to the address registered in the auth server for THIS account, and handed to
 * the database only to be bcrypt-hashed; all limits (expiry, single use, replacement, attempts,
 * resend cooldown, per-account and per-client rate limits, lockout) are enforced in the database
 * under a per-account lock. The code never appears in logs, responses or events.
 *
 * sign_in works for a session the database still holds ('mfa_required'); enable / disable need a
 * fully verified session ('full') — so an unverified session can never turn the step off.
 */
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { assertActiveAccount } from "@/lib/security/requireActiveAccount";

export const SECOND_FACTOR_TTL_MINUTES = 10;

const PURPOSE = z.enum(["sign_in", "enable", "disable"]);
type Purpose = z.infer<typeof PURPOSE>;

export type SecondFactorFailure =
  | "invalid"
  | "expired"
  | "used"
  | "superseded"
  | "too_many"
  | "locked"
  | "rate_limited"
  | "cooldown"
  | "email_failed"
  | "state"
  | "session"
  | "no_code"
  | "error";

type Rpc = {
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }>;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function sessionOf(claims: unknown): string {
  const sid = (claims as { session_id?: unknown } | null)?.session_id;
  if (typeof sid !== "string" || !UUID.test(sid)) throw new Error("Unauthorized: no session");
  return sid;
}

/** Uniform 6-digit code from a CSPRNG (rejection sampling: no modulo bias). */
export function generateSecondFactorCode(
  random: (a: Uint32Array) => Uint32Array = (a) => crypto.getRandomValues(a),
): string {
  const limit = Math.floor(0x1_0000_0000 / 1_000_000) * 1_000_000;
  const buf = new Uint32Array(1);
  for (;;) {
    const v = random(buf)[0]!;
    if (v < limit) return String(v % 1_000_000).padStart(6, "0");
  }
}

/** "c•••@example.com": enough for the person to recognise their address. */
export function maskEmail(email: string): string {
  const [user = "", domain = ""] = email.split("@");
  if (!domain) return "•••";
  return `${user.slice(0, 1)}•••@${domain}`;
}

async function admin(): Promise<
  Rpc & {
    auth: {
      admin: {
        getUserById(id: string): Promise<{ data: { user: { email?: string | null } | null } }>;
      };
    };
  }
> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as never;
}

function reasonOf(data: unknown): {
  ok: boolean;
  reason: SecondFactorFailure;
  retryAfter?: number;
  attemptsLeft?: number;
} {
  const o = (data ?? {}) as Record<string, unknown>;
  if (o["ok"] === true) return { ok: true, reason: "error" };
  const r = typeof o["reason"] === "string" ? (o["reason"] as SecondFactorFailure) : "error";
  return {
    ok: false,
    reason: r,
    ...(typeof o["retryAfter"] === "number" ? { retryAfter: o["retryAfter"] } : {}),
    ...(typeof o["attemptsLeft"] === "number" ? { attemptsLeft: o["attemptsLeft"] } : {}),
  };
}

export const getSecondFactorState = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(
    async ({
      context,
    }): Promise<{
      enabled: boolean;
      pending: boolean;
      legacyTotp: boolean;
      email: string | null;
    }> => {
      const sid = sessionOf(context.claims);
      const db = await admin();
      const { data, error } = await db.rpc("second_factor_state", {
        _user_id: context.userId,
        _session_id: sid,
      });
      if (error || !data || typeof data !== "object") throw new Error("SECOND_FACTOR_STATE_FAILED");
      const s = data as Record<string, unknown>;
      const legacyTotp = Number(s["legacyTotp"] ?? 0) > 0 && s["aal"] !== "aal2";
      const enabled = s["enabled"] === true;
      const { data: u } = await db.auth.admin.getUserById(context.userId);
      return {
        enabled,
        pending: enabled && s["sessionVerified"] !== true,
        legacyTotp,
        email: u.user?.email ? maskEmail(u.user.email) : null,
      };
    },
  );

export const sendSecondFactorCode = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ purpose: PURPOSE }).strict().parse(input))
  .handler(
    async ({
      data,
      context,
    }): Promise<
      | { ok: true; ttlMinutes: number; email: string }
      | { ok: false; reason: SecondFactorFailure; retryAfter?: number }
    > => {
      const sid = sessionOf(context.claims);
      if (data.purpose !== "sign_in") await assertActiveAccount(context.supabase);
      const db = await admin();
      const { securityClientHash, recordSecurityEvent } =
        await import("@/lib/security/securityEvents.server");
      const clientHash = await securityClientHash(getRequest()?.headers);
      const { data: u } = await db.auth.admin.getUserById(context.userId);
      const to = u.user?.email ?? null;
      if (!to) return { ok: false, reason: "email_failed" };

      const code = generateSecondFactorCode();
      const { data: issued, error } = await db.rpc("second_factor_issue", {
        _user_id: context.userId,
        _session_id: sid,
        _purpose: data.purpose,
        _code: code,
        _client_hash: clientHash,
      });
      if (error) return { ok: false, reason: "error" };
      const r = reasonOf(issued);
      if (!r.ok) {
        if (r.reason === "locked" || r.reason === "rate_limited") {
          await recordSecurityEvent({
            type: "auth.second_factor.limited",
            severity: "warning",
            outcome: "limited",
            source: "app",
            userId: context.userId,
            sessionId: sid,
            resource: data.purpose,
            clientHash,
            context: { reason: r.reason },
          });
        }
        return {
          ok: false,
          reason: r.reason,
          ...(r.retryAfter ? { retryAfter: r.retryAfter } : {}),
        };
      }
      const codeId = String((issued as Record<string, unknown>)["codeId"] ?? "");

      const { resolveRecipient } = await import("@/lib/email/email.events.server");
      const recipient = await resolveRecipient(context.userId).catch(() => null);
      const { renderSecondFactorCode } = await import("@/lib/email/secondFactorCode.templates");
      const m = renderSecondFactorCode({
        code,
        purpose: data.purpose,
        locale: recipient?.locale ?? "pt-BR",
        minutes: SECOND_FACTOR_TTL_MINUTES,
      });
      const { sendTransactionalEmail } = await import("@/lib/email/email.dispatch.server");
      const out = await sendTransactionalEmail({
        to,
        subject: m.subject,
        html: m.html,
        text: m.text,
        idempotencyKey: `second-factor:${codeId}`,
        kind: "security_notice",
        userId: context.userId,
        locale: recipient?.locale ?? "pt-BR",
      }).catch(() => ({ status: "failed" as const }));
      if (out.status === "failed" || out.status === "skipped") {
        // A code nobody received must never be usable.
        await db.rpc("second_factor_withdraw", { _code_id: codeId, _user_id: context.userId });
        await recordSecurityEvent({
          type: "auth.second_factor.email_failed",
          severity: "warning",
          outcome: "error",
          source: "app",
          userId: context.userId,
          sessionId: sid,
          resource: data.purpose,
        });
        return { ok: false, reason: "email_failed" };
      }
      return { ok: true, ttlMinutes: SECOND_FACTOR_TTL_MINUTES, email: maskEmail(to) };
    },
  );

export const verifySecondFactorCode = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({ purpose: PURPOSE, code: z.string().regex(/^\d{6}$/) })
      .strict()
      .parse(input),
  )
  .handler(
    async ({
      data,
      context,
    }): Promise<
      | { ok: true }
      | { ok: false; reason: SecondFactorFailure; attemptsLeft?: number; retryAfter?: number }
    > => {
      const sid = sessionOf(context.claims);
      if (data.purpose !== "sign_in") await assertActiveAccount(context.supabase);
      const db = await admin();
      const { data: out, error } = await db.rpc("second_factor_verify", {
        _user_id: context.userId,
        _session_id: sid,
        _purpose: data.purpose,
        _code: data.code,
      });
      if (error) return { ok: false, reason: "error" };
      const r = reasonOf(out);
      if (r.ok) {
        if (data.purpose !== "sign_in") await sendChangeAlert(context.userId, data.purpose);
        return { ok: true };
      }
      if (r.reason === "locked") {
        const { recordSecurityEvent } = await import("@/lib/security/securityEvents.server");
        await recordSecurityEvent({
          type: "auth.second_factor.locked",
          severity: "critical",
          outcome: "denied",
          source: "app",
          userId: context.userId,
          sessionId: sid,
          resource: data.purpose,
          alert: {
            detail:
              "Muitas tentativas erradas de código de verificação em uma conta (bloqueio de 15 min).",
            path: "/admin",
          },
        });
      }
      return {
        ok: false,
        reason: r.reason,
        ...(r.attemptsLeft !== undefined ? { attemptsLeft: r.attemptsLeft } : {}),
        ...(r.retryAfter ? { retryAfter: r.retryAfter } : {}),
      };
    },
  );

/** Takeover alert (Phase 5 template) after the step is turned on or off. */
async function sendChangeAlert(
  userId: string,
  purpose: Exclude<Purpose, "sign_in">,
): Promise<void> {
  try {
    const { resolveRecipient } = await import("@/lib/email/email.events.server");
    const r = await resolveRecipient(userId);
    if (!r) return;
    const { renderSecurityAlert } = await import("@/lib/email/securityAlerts.templates");
    const now = new Date();
    const m = renderSecurityAlert({
      event: purpose === "enable" ? "mfa_enabled" : "mfa_disabled",
      locale: r.locale,
      name: r.name,
      at: now,
      secondFactorOn: purpose === "enable",
      activeSessions: null,
    });
    const { sendTransactionalEmail } = await import("@/lib/email/email.dispatch.server");
    await sendTransactionalEmail({
      to: r.email,
      subject: m.subject,
      html: m.html,
      text: m.text,
      idempotencyKey: `secalert:${userId}:${purpose}:${Math.floor(now.getTime() / 600_000)}`,
      kind: "security_notice",
      userId,
      locale: r.locale,
    });
  } catch {
    /* best effort */
  }
}
