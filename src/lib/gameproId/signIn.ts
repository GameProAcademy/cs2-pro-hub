/** Browser side of "Entrar com GamePro ID" and of the silent single sign-on. */
import type { Provider } from "@supabase/supabase-js";

import { supabase } from "@/integrations/supabase/client";
import { safeReturnTo } from "@/lib/postLogin";
import { GAMEPRO_ID_PROVIDER, markSilentAttempt } from "./config";

export async function startGameProIdSignIn(opts: {
  returnTo?: string | undefined;
  silent?: boolean;
  /** Opens the GamePro ID straight on "create account". */
  register?: boolean;
}): Promise<boolean> {
  const callback = new URL("/auth/gamepro", window.location.origin);
  const returnTo = safeReturnTo(opts.returnTo);
  if (returnTo) callback.searchParams.set("returnTo", returnTo);
  if (opts.silent) {
    callback.searchParams.set("silent", "1");
    markSilentAttempt(window.sessionStorage);
  }
  const { error } = await supabase.auth.signInWithOAuth({
    provider: GAMEPRO_ID_PROVIDER as Provider,
    options: {
      redirectTo: callback.toString(),
      scopes: "openid profile email",
      ...(opts.silent
        ? { queryParams: { prompt: "none" } }
        : opts.register
          ? { queryParams: { gp_mode: "register" } }
          : {}),
    },
  });
  return !error;
}
