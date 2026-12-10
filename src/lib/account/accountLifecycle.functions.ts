/**
 * Missão 3 (Frente 2) — account lifecycle server functions.
 *
 * - `checkSignIn`: called right after a successful sign-in. Records the IP (Cloudflare header
 *   only), enforces bans (the account is deactivated and its auth user banned) and says where
 *   the person may go: the app, the restricted reactivation page, or nowhere (generic message:
 *   never which indicator matched).
 * - `signupPrecheck`: advisory check before creating an account (same generic answer). The
 *   binding enforcement is `checkSignIn` + the auth-level ban.
 * - `reactivateMyAccount`: the restricted session's only action besides uploading a demo.
 */
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { trustedClientIp } from "@/lib/account/clientIp.server";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

export type SignInVerdict = "active" | "reactivate" | "blocked";

const BAN_FOREVER = "876000h";

export const checkSignIn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<{ verdict: SignInVerdict }> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin as Db;
    const ip = trustedClientIp(getRequest()?.headers);
    const { data: profile } = await admin
      .from("profiles")
      .select("email, status")
      .eq("id", context.userId)
      .maybeSingle();
    if (!profile) return { verdict: "blocked" };
    if (ip) await admin.rpc("account_network_touch", { _user_id: context.userId, _ip: ip });
    const { data: banned } = await admin.rpc("account_ban_check", {
      _email: profile.email ?? "",
      _ip: ip ?? "",
    });
    if (banned === true) {
      await admin.rpc("account_block_banned", { _user_id: context.userId });
      await admin.auth.admin
        .updateUserById(context.userId, { ban_duration: BAN_FOREVER })
        .catch(() => null);
      return { verdict: "blocked" };
    }
    if (profile.status === "active") {
      await admin
        .from("profiles")
        .update({ last_login_at: new Date().toISOString() })
        .eq("id", context.userId);
      return { verdict: "active" };
    }
    const { data: l } = await admin
      .from("account_lifecycle")
      .select("deactivation_reason")
      .eq("user_id", context.userId)
      .maybeSingle();
    return { verdict: l?.deactivation_reason === "inactivity" ? "reactivate" : "blocked" };
  });

export const signupPrecheck = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) =>
    z
      .object({ email: z.string().trim().max(320), termsAccepted: z.boolean().optional() })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }): Promise<{ ok: boolean }> => {
    // the Terms must be accepted to create an account from the form (2026-12-10)
    if (data.termsAccepted === false) return { ok: false };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const ip = trustedClientIp(getRequest()?.headers);
    // Security Hardening 1.0: this endpoint is public, so it must not tell anyone whether an e-mail
    // address is banned (that let anyone test addresses). Only the requester's own network address is
    // checked here; e-mail and combined bans are enforced at the first sign-in (checkSignIn bans the
    // account in Auth and blocks it) and the response is the same for every address.
    const { data: banned } = await (supabaseAdmin as Db).rpc("account_ban_check", {
      _email: "",
      _ip: ip ?? "",
    });
    return { ok: banned !== true };
  });

export const getMyReactivationState = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<{ eligible: boolean }> => {
    const { data } = await (context.supabase as Db).rpc("my_reactivation_state");
    return { eligible: (data as { eligible?: boolean } | null)?.eligible === true };
  });

export const reactivateMyAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<{ reactivated: boolean }> => {
    const { data } = await (context.supabase as Db).rpc("reactivate_my_account");
    if (data === true) {
      // 2026-12-10: confirmation in the person's language (never blocks the reactivation).
      const { sendAccountNoticeSafely } = await import("@/lib/account/accountNotices.server");
      await sendAccountNoticeSafely(context.userId, "reactivated_demo", new Date().toISOString());
    }
    return { reactivated: data === true };
  });
