/**
 * Security Program Phase 9 — security events (SERVER ONLY).
 *
 * Writes one row to the append-only `security_events` table through `record_security_event`
 * (service role). Best effort: recording never breaks the user's action. Never pass passwords,
 * tokens, cookies, secrets, API keys or verification codes — the database drops credential-looking
 * context keys anyway. The client address is stored only as a salted SHA-256 prefix.
 *
 * Critical events also reach the administrators through the existing admin alert channel, at most
 * once per event type per hour (dedupe key), so an attack cannot become an e-mail flood.
 */
import { trustedClientIp } from "@/lib/account/clientIp.server";

export type SecuritySeverity = "info" | "warning" | "critical";
export type SecurityOutcome = "success" | "failure" | "denied" | "limited" | "error";
export type SecuritySource = "app" | "db" | "worker" | "auth" | "coach" | "pipeline" | "admin";

export interface SecurityEventInput {
  type: string;
  severity: SecuritySeverity;
  outcome: SecurityOutcome;
  source: SecuritySource;
  userId?: string | null;
  sessionId?: string | null;
  resource?: string | null;
  jobId?: string | null;
  requestId?: string | null;
  clientHash?: string | null;
  context?: Record<string, string | number | boolean | null>;
  /** Critical events only: e-mail the administrators (deduplicated per type and hour). */
  alert?: { detail: string; path: string };
}

const EVENT_TYPE = /^[a-z0-9_]+(\.[a-z0-9_]+){1,3}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Salted, truncated SHA-256 of the Cloudflare client address (never the address itself). */
export async function securityClientHash(
  headers: Headers | null | undefined,
): Promise<string | null> {
  const ip = trustedClientIp(headers)?.toLowerCase();
  if (!ip) return null;
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`cs2pro-security-events:${ip}`),
  );
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, 32);
}

export async function recordSecurityEvent(e: SecurityEventInput): Promise<void> {
  if (!EVENT_TYPE.test(e.type) || e.type.length > 64) return;
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = supabaseAdmin as unknown as {
      rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ error: unknown }>;
    };
    await db.rpc("record_security_event", {
      _event_type: e.type,
      _severity: e.severity,
      _outcome: e.outcome,
      _source: e.source,
      _user_id: e.userId && UUID.test(e.userId) ? e.userId : null,
      _session_id: e.sessionId && UUID.test(e.sessionId) ? e.sessionId : null,
      _resource: e.resource ?? null,
      _request_id: e.requestId ?? null,
      _job_id: e.jobId && UUID.test(e.jobId) ? e.jobId : null,
      _client_hash: e.clientHash ?? null,
      _context: e.context ?? {},
    });
  } catch {
    /* best effort */
  }
  if (e.severity === "critical" && e.alert) {
    try {
      const { sendAdminAlert } = await import("@/lib/admin/adminAlerts.server");
      const hour = new Date().toISOString().slice(0, 13);
      await sendAdminAlert({
        kind: "security_incident",
        dedupeKey: `${e.type}:${hour}`,
        detail: e.alert.detail,
        path: e.alert.path,
      });
    } catch {
      /* best effort */
    }
  }
}
