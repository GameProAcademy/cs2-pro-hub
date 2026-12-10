/**
 * Public endpoints behind the e-mail buttons (2026-12-10): one-click sign-in and "stop receiving
 * reminders". No session is required — the random token from the e-mail is the credential.
 *
 * Sign-in: the token is consumed (single use, 7 days, void after a newer sign-in) and exchanged
 * for a one-time Supabase session token hash, the same mechanism as "Continue with FACEIT". The
 * browser then runs the normal sign-in check (`checkSignIn`): bans and administrator
 * deactivations stay blocked; an account deactivated for inactivity gets the restricted
 * reactivation session. The request is a POST made by the page's script, so link scanners that
 * only fetch the URL never consume a token.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const tokenInput = z.object({ token: z.string().max(100) }).strict();

export type EmailSignInResult =
  | { ok: true; tokenHash: string; verdict: "active" | "reactivate" }
  | { ok: false; reason: "invalid" | "blocked" };

export const consumeEmailSignIn = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => tokenInput.parse(input))
  .handler(async ({ data }): Promise<EmailSignInResult> => {
    const { hashEmailToken, isEmailToken } = await import("@/lib/account/accountNotices.server");
    if (!isEmailToken(data.token)) return { ok: false, reason: "invalid" };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabaseAdmin as any;
    const { data: rows, error } = await db.rpc("account_email_link_consume_autologin", {
      _token_hash: hashEmailToken(data.token),
    });
    const row = Array.isArray(rows) ? rows[0] : null;
    if (error || !row) return { ok: false, reason: "invalid" };
    if (row.verdict !== "active" && row.verdict !== "reactivate")
      return { ok: false, reason: "blocked" };
    const { data: user } = await db.auth.admin.getUserById(row.user_id);
    const email = user?.user?.email;
    if (!email) return { ok: false, reason: "invalid" };
    const link = await db.auth.admin.generateLink({ type: "magiclink", email });
    const tokenHash = link.data?.properties?.hashed_token;
    if (link.error || !tokenHash) return { ok: false, reason: "invalid" };
    return { ok: true, tokenHash, verdict: row.verdict };
  });

export const unsubscribeReminders = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => tokenInput.parse(input))
  .handler(async ({ data }): Promise<{ ok: boolean }> => {
    const { hashEmailToken, isEmailToken } = await import("@/lib/account/accountNotices.server");
    if (!isEmailToken(data.token)) return { ok: false };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: ok, error } = await (supabaseAdmin as any).rpc("account_email_unsubscribe", {
      _token_hash: hashEmailToken(data.token),
    });
    return { ok: !error && ok === true };
  });

/** Reads the token from a URL fragment like `#t=<token>`. */
export function tokenFromHash(hash: string): string | null {
  const t = new URLSearchParams(hash.replace(/^#/, "")).get("t");
  return t && /^[A-Za-z0-9_-]{43}$/.test(t) ? t : null;
}
