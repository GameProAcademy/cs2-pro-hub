/**
 * CS2 INSIGHTS Security Hardening 1.0 — server functions only run for an ACTIVE account with a LIVE session.
 *
 * `requireSupabaseAuth` (generated, not edited) verifies the access token's signature locally
 * (`getClaims`): it does not know whether the session was signed out / revoked or the account was
 * deactivated since the token was issued. Many server functions then read with the service role,
 * which bypasses RLS. This middleware asks the database, for the caller only
 * (`caller_account_access()`: live session in auth.sessions + profile status), and refuses anything
 * but 'full'.
 *
 * Exceptions (they keep plain `requireSupabaseAuth`, see ACTIVE_ACCOUNT_EXEMPT): sign-in /
 * reactivation. The upload pipeline uses `requireUploadAccess` ('full' or 'reactivation').
 */
import { createMiddleware } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/** Server-function modules that must keep working for the restricted reactivation session. */
export const ACTIVE_ACCOUNT_EXEMPT = [
  "src/lib/account/accountLifecycle.functions.ts",
  // Advanced Defense §1.2: serves the session the database still holds for the e-mail code
  // ('mfa_required'); enable/disable call assertActiveAccount() themselves.
  "src/lib/security/secondFactor.functions.ts",
] as const;

/**
 * Security Program Phase 6: the upload pipeline used to keep plain `requireSupabaseAuth`, so a
 * revoked / deactivated session (whose token signature is still valid for up to an hour) or a
 * session still owing its second step could reach functions that write with the service role
 * (e.g. reserving uploads). These modules now require a live session of an account in 'full' or
 * 'reactivation' state — exactly what the storage policy for demos already allowed.
 */
export const UPLOAD_ACCESS_MODULES = [
  "src/lib/pipeline.functions.ts",
  "src/lib/pipeline-identity.functions.ts",
  "src/lib/client-parser/clientParser.functions.ts",
  // W3: chunked R2 demo upload (start/part/complete/abort) — same upload-session requirement.
  "src/lib/pipeline/r2Upload.functions.ts",
] as const;

export const ACCOUNT_INACTIVE_ERROR = "Unauthorized: account session is not active";
/**
 * Security Program Phase 2 (optional MFA): the account chose a second factor and this session has
 * not verified it yet (`caller_account_access()` = 'mfa_required'). Distinct message so the client
 * can send the person to /mfa instead of signing them out.
 */
export const MFA_REQUIRED_ERROR = "Unauthorized: MFA verification required";

type AccessRpc = {
  rpc(fn: "caller_account_access"): PromiseLike<{ data: unknown; error: unknown }>;
};

export async function assertActiveAccount(client: unknown): Promise<void> {
  let access: unknown = null;
  try {
    const { data, error } = await (client as AccessRpc).rpc("caller_account_access");
    access = error ? null : data;
  } catch {
    access = null;
  }
  if (access === "mfa_required") throw new Error(MFA_REQUIRED_ERROR);
  // Fail closed: anything but a confirmed 'full' is refused.
  if (access !== "full") throw new Error(ACCOUNT_INACTIVE_ERROR);
}

/** 'full' or 'reactivation' only (fail closed on anything else, including errors). */
export async function assertUploadAccess(client: unknown): Promise<void> {
  let access: unknown = null;
  try {
    const { data, error } = await (client as AccessRpc).rpc("caller_account_access");
    access = error ? null : data;
  } catch {
    access = null;
  }
  if (access === "mfa_required") throw new Error(MFA_REQUIRED_ERROR);
  if (access !== "full" && access !== "reactivation") throw new Error(ACCOUNT_INACTIVE_ERROR);
}

export const requireUploadAccess = createMiddleware({ type: "function" })
  .middleware([requireSupabaseAuth])
  .server(async ({ next, context }) => {
    await assertUploadAccess(context.supabase);
    return next();
  });

export const requireActiveAccount = createMiddleware({ type: "function" })
  .middleware([requireSupabaseAuth])
  .server(async ({ next, context }) => {
    await assertActiveAccount(context.supabase);
    return next();
  });
