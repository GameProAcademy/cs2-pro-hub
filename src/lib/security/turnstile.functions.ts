/**
 * Security Program Phase 3 — the PUBLIC Turnstile site key, read from the server runtime so the
 * owner configures it once (Lovable secret `TURNSTILE_SITE_KEY`; it is public by design) without a
 * code change. Absent → no widget is shown and no token is sent.
 */
import { createServerFn } from "@tanstack/react-start";

export const getTurnstileSiteKey = createServerFn({ method: "GET" }).handler(
  async (): Promise<{ siteKey: string | null }> => {
    const v = process.env["TURNSTILE_SITE_KEY"];
    return { siteKey: v && /^[0-9A-Za-z_-]{10,100}$/.test(v.trim()) ? v.trim() : null };
  },
);
