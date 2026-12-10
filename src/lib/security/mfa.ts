/**
 * CS2 PRO Security Program — Phase 2: OPTIONAL multi-factor authentication (TOTP), client side.
 *
 * MFA is voluntary for everyone (owner decision): an account without a verified factor never sees
 * a second-factor step. The client only ROUTES on the assurance level; the enforcement is the
 * server's: `caller_account_access()` returns `mfa_required` for an AAL1 session of an account
 * with a verified factor (RLS, PostgREST hook and `requireActiveAccount` all refuse it).
 */
import { supabase } from "@/integrations/supabase/client";

export type MfaStep = "none" | "verify";

/** True when the account opted into MFA and this session has not verified the second factor yet. */
export async function mfaStep(): Promise<MfaStep> {
  const { data, error } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (error || !data) return "none";
  return data.nextLevel === "aal2" && data.currentLevel !== "aal2" ? "verify" : "none";
}

/** Only digits, exactly six: what every authenticator app shows for TOTP. */
export function normalizeTotp(raw: string): string | null {
  const code = raw.replace(/\s+/g, "");
  return /^\d{6}$/.test(code) ? code : null;
}

export interface TotpFactor {
  id: string;
  name: string;
  status: "verified" | "unverified";
  createdAt: string;
}

export async function listTotpFactors(): Promise<TotpFactor[]> {
  const { data, error } = await supabase.auth.mfa.listFactors();
  if (error || !data) return [];
  return (data.all ?? [])
    .filter((f) => f.factor_type === "totp")
    .map((f) => ({
      id: f.id,
      name: f.friendly_name ?? "",
      status: f.status === "verified" ? "verified" : "unverified",
      createdAt: f.created_at,
    }));
}

/** Verifies a code for one factor; on success the auth server upgrades THIS session to AAL2. */
export async function verifyTotp(factorId: string, code: string): Promise<boolean> {
  const { data: challenge, error: cErr } = await supabase.auth.mfa.challenge({ factorId });
  if (cErr || !challenge) return false;
  const { error } = await supabase.auth.mfa.verify({
    factorId,
    challengeId: challenge.id,
    code,
  });
  return !error;
}
