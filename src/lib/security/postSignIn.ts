/**
 * What happens after the credentials (and, when the account opted into it, the second factor) are
 * accepted: the server records the sign-in and enforces bans (`checkSignIn`), the profile must be
 * active, and the Master Admin lands on the Command Center. Shared by /login and /mfa so both paths
 * apply the same fail-closed rules.
 */
import { supabase } from "@/integrations/supabase/client";
import { checkSignIn, type SignInVerdict } from "@/lib/account/accountLifecycle.functions";
import { getAdminSessionProbe } from "@/lib/admin.functions";
import { fetchAccountStatus } from "@/lib/auth";
import { postLoginTarget, safeReturnTo } from "@/lib/postLogin";

export type FinishSignIn =
  { kind: "go"; to: string } | { kind: "reactivate" } | { kind: "mfa" } | { kind: "inactive" };

export async function finishSignIn(
  userId: string,
  returnTo: string | null | undefined,
): Promise<FinishSignIn> {
  let verdict: SignInVerdict = "blocked";
  try {
    verdict = (await checkSignIn()).verdict;
  } catch {
    verdict = "blocked";
  }
  if (verdict === "reactivate") return { kind: "reactivate" };
  const status = verdict === "active" ? await fetchAccountStatus(userId) : "inactive";
  // The second step is still owed (never sign the person out for that).
  if (status === "mfa") return { kind: "mfa" };
  if (status !== "active") {
    await supabase.auth.signOut();
    return { kind: "inactive" };
  }
  let isAdmin = false;
  if (!safeReturnTo(returnTo)) {
    try {
      isAdmin = !!(await getAdminSessionProbe())?.isMaster;
    } catch {
      isAdmin = false;
    }
  }
  return { kind: "go", to: postLoginTarget({ returnTo, isAdmin }) };
}
