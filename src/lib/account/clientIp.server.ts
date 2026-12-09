/**
 * Missão 3 (F2) — the visitor's IP, server-side only.
 *
 * gamepro.network is served through Cloudflare (verified: responses carry `server: cloudflare`
 * and `cf-ray`). Cloudflare sets `cf-connecting-ip` itself and overwrites any value a client
 * sends, so that is the ONLY header trusted. `X-Forwarded-For` / `X-Real-IP` are client
 * controllable and are never read. No header → no IP (null), never a guess.
 */
export function trustedClientIp(headers: Headers | null | undefined): string | null {
  const v = headers?.get("cf-connecting-ip")?.trim();
  if (!v) return null;
  // IPv4 or IPv6 literal only
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(v) || /^[0-9a-f:]{2,45}$/i.test(v)) return v;
  return null;
}
