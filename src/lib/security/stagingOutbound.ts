/**
 * W6/W7 — outbound guard for the STAGING runtime.
 *
 * The staging database (`cs2pro` before the cutover) holds copies of real accounts. A scheduled
 * task or a manual test there must never reach a real person. When `STAGING_GATE` is set:
 *   - a transactional e-mail goes out only to an address allowlisted in
 *     `STAGING_EMAIL_ALLOWLIST` (comma-separated exact addresses or `@domain` entries);
 *     empty or missing list = nothing goes out (fail closed);
 *   - the Sender (marketing) provider is disabled unless `STAGING_SENDER_ENABLED=1`.
 * Production (no `STAGING_GATE`) is unaffected.
 */

type Env = Record<string, string | undefined>;

export function isStagingRuntime(env: Env): boolean {
  return Boolean((env["STAGING_GATE"] ?? "").trim());
}

export function stagingRecipientAllowed(address: string, env: Env): boolean {
  if (!isStagingRuntime(env)) return true;
  const to = address.trim().toLowerCase();
  const at = to.lastIndexOf("@");
  if (at <= 0 || at === to.length - 1) return false;
  const domain = to.slice(at);
  const entries = (env["STAGING_EMAIL_ALLOWLIST"] ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return entries.some((e) => (e.startsWith("@") ? e === domain : e === to));
}

export function stagingSenderAllowed(env: Env): boolean {
  return !isStagingRuntime(env) || (env["STAGING_SENDER_ENABLED"] ?? "").trim() === "1";
}
