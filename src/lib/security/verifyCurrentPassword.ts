/**
 * Re-checks the CURRENT password without touching the browser's session (Advanced Defense §1.2).
 *
 * The password change used to re-authenticate with `signInWithPassword` on the app's own client,
 * which REPLACED the session with a brand-new one — and a new session of an account that turned on
 * two-step verification is held by the database until it verifies a code. Here the check runs on a
 * separate, in-memory client (nothing persisted, no auto refresh) and that throw-away session is
 * signed out immediately (scope "local": only that one). The person's current, already verified
 * session keeps doing the update.
 */
import { createClient } from "@supabase/supabase-js";

function isNewKey(v: string) {
  return v.startsWith("sb_publishable_") || v.startsWith("sb_secret_");
}

export async function verifyCurrentPassword(input: {
  email: string;
  password: string;
  captchaToken?: string | null;
}): Promise<"ok" | "wrong" | "captcha"> {
  const url = import.meta.env["VITE_SUPABASE_URL"] as string | undefined;
  const key = import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"] as string | undefined;
  if (!url || !key) return "wrong";
  const client = createClient(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
      storageKey: "cs2pro-password-recheck",
    },
    global: {
      fetch: (input, init) => {
        const headers = new Headers(init?.headers);
        if (isNewKey(key) && headers.get("Authorization") === `Bearer ${key}`) {
          headers.delete("Authorization");
        }
        headers.set("apikey", key);
        return fetch(input, { ...init, headers });
      },
    },
  });
  const { error } = await client.auth.signInWithPassword({
    email: input.email,
    password: input.password,
    ...(input.captchaToken ? { options: { captchaToken: input.captchaToken } } : {}),
  });
  if (error) return (error.message ?? "").toLowerCase().includes("captcha") ? "captcha" : "wrong";
  await client.auth.signOut({ scope: "local" }).catch(() => undefined);
  return "ok";
}
