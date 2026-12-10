/** Security Program Phase 5 — the account's own sessions (client side; rows come from RPCs). */
import { supabase } from "@/integrations/supabase/client";

export interface MySession {
  id: string;
  createdAt: string;
  lastActiveAt: string;
  device: string;
  aal: string;
  isCurrent: boolean;
}

type Rpc = {
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }>;
};
const db = () => supabase as unknown as Rpc;

/** "Chrome · Windows" from a user agent; never shows the raw string. */
export function deviceLabel(ua: string | null | undefined): string {
  const s = ua ?? "";
  const browser = /Edg\//.test(s)
    ? "Edge"
    : /OPR\//.test(s)
      ? "Opera"
      : /Firefox\//.test(s)
        ? "Firefox"
        : /Chrome\//.test(s)
          ? "Chrome"
          : /Safari\//.test(s)
            ? "Safari"
            : null;
  const os = /Android/.test(s)
    ? "Android"
    : /iPhone|iPad|iOS/.test(s)
      ? "iOS"
      : /Windows/.test(s)
        ? "Windows"
        : /Mac OS X|Macintosh/.test(s)
          ? "macOS"
          : /Linux/.test(s)
            ? "Linux"
            : null;
  return [browser, os].filter(Boolean).join(" · ") || "—";
}

export async function listMySessions(): Promise<MySession[]> {
  const { data, error } = await db().rpc("my_sessions");
  if (error || !Array.isArray(data)) throw new Error("SESSIONS_READ_FAILED");
  return (data as Array<Record<string, unknown>>).map((r) => ({
    id: String(r["id"]),
    createdAt: String(r["created_at"]),
    lastActiveAt: String(r["last_active_at"]),
    device: deviceLabel(typeof r["user_agent"] === "string" ? r["user_agent"] : null),
    aal: String(r["aal"] ?? "aal1"),
    isCurrent: r["is_current"] === true,
  }));
}

export async function revokeMySession(id: string): Promise<boolean> {
  const { data, error } = await db().rpc("revoke_my_session", { _session_id: id });
  return !error && data === true;
}

export async function mySecurityOverview(): Promise<{
  mfaDevices: number;
  activeSessions: number;
  lastSignInAt: string | null;
} | null> {
  const { data, error } = await db().rpc("my_security_overview");
  if (error || !data || typeof data !== "object") return null;
  const o = data as Record<string, unknown>;
  return {
    mfaDevices: Number(o["mfaDevices"] ?? 0),
    activeSessions: Number(o["activeSessions"] ?? 0),
    lastSignInAt: typeof o["lastSignInAt"] === "string" ? o["lastSignInAt"] : null,
  };
}
