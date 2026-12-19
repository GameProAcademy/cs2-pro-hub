/**
 * CS2 INSIGHTS Security Program — OPTIONAL two-step verification, client side.
 *
 * Advanced Defense §1.2: the method is a 6-digit code sent to the account's e-mail (server
 * functions in `secondFactor.functions.ts`). The legacy authenticator-app (TOTP) helpers below
 * only let an account that still has an old factor sign in once and remove it.
 *
 * The client only ROUTES; the enforcement is the database's: `caller_account_access()` returns
 * `mfa_required` for a session that has not completed the step (RLS, PostgREST pre-request hook,
 * storage policies and `requireActiveAccount` all refuse it).
 */
import type { TranslationKey } from "@/i18n";
import { supabase } from "@/integrations/supabase/client";
import type { SecondFactorFailure } from "@/lib/security/secondFactor.functions";

export type MfaStep = "none" | "verify";

/** The database's own answer for this session: `MFA_REQUIRED` from the pre-request hook. */
export const MFA_REQUIRED_DB_ERROR = "MFA_REQUIRED";

/**
 * Whether this session still owes the second step. Asked to the DATABASE (one tiny read): the
 * pre-request hook answers `MFA_REQUIRED` for an account that enabled the step (e-mail code or a
 * legacy authenticator) until this session verified it. Any other outcome → "none".
 */
export async function mfaStep(): Promise<MfaStep> {
  const { error } = await supabase.from("profiles").select("id").limit(1);
  return error?.message === MFA_REQUIRED_DB_ERROR ? "verify" : "none";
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

/** The message for each server answer (never a raw server string). */
export function secondFactorErrorKey(reason: SecondFactorFailure): TranslationKey {
  switch (reason) {
    case "invalid":
    case "expired":
    case "used":
    case "superseded":
    case "too_many":
    case "locked":
    case "rate_limited":
    case "cooldown":
    case "email_failed":
      return `mfa.err.${reason}` as TranslationKey;
    case "no_code":
      return "mfa.err.expired";
    default:
      return "mfa.errorGeneric";
  }
}
