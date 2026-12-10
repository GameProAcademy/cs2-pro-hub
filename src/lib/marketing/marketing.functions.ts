/**
 * Missão 3 (F4) — marketing consent (player) and the Sender panel (admin master).
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireActiveAccount } from "@/lib/security/requireActiveAccount";
import { resolveAdmin, type Ctx } from "@/lib/admin.functions";
import { MARKETING_CONSENT_VERSION } from "@/lib/marketing/provider";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

export interface MyMarketingConsent {
  granted: boolean;
  version: string | null;
  grantedAt: string | null;
  revokedAt: string | null;
}

export const getMyMarketingConsent = createServerFn({ method: "GET" })
  .middleware([requireActiveAccount])
  .handler(async ({ context }): Promise<MyMarketingConsent> => {
    const { data, error } = await (context.supabase as Db).rpc("my_marketing_consent");
    if (error) throw new Error("CONSENT_UNAVAILABLE");
    return data as MyMarketingConsent;
  });

export const setMyMarketingConsent = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .inputValidator((i: unknown) => z.object({ granted: z.boolean() }).strict().parse(i))
  .handler(async ({ context, data }): Promise<MyMarketingConsent> => {
    const { data: out, error } = await (context.supabase as Db).rpc("set_my_marketing_consent", {
      _granted: data.granted,
      _version: MARKETING_CONSENT_VERSION,
      _source: "settings",
    });
    if (error) throw new Error("CONSENT_UNAVAILABLE");
    return out as MyMarketingConsent;
  });

export interface MarketingAdminView {
  provider: string;
  state: "ok" | "not_configured" | "invalid_token" | "unreachable";
  groups: Record<string, boolean> | null;
  overview: {
    byLocale: Record<string, number>;
    granted: number;
    revoked: number;
    pending: number;
    failed: number;
    done: number;
    lastSyncAt: string | null;
  };
}

export const adminMarketingStatus = createServerFn({ method: "GET" })
  .middleware([requireActiveAccount])
  .handler(async ({ context }): Promise<MarketingAdminView> => {
    await resolveAdmin(context as unknown as Ctx);
    const { data: overview, error } = await (context.supabase as Db).rpc(
      "admin_marketing_overview",
    );
    if (error) throw new Error("ADMIN_UNAVAILABLE");
    const { getMarketingProvider } = await import("@/lib/marketing/sender.server");
    const provider = getMarketingProvider();
    let groups: Record<string, boolean> | null = null;
    let state: MarketingAdminView["state"] = provider.state;
    if (provider.state === "ok") {
      // A present token is not proof it works: check it live (one read-only call).
      const health = provider.health
        ? await provider.health().catch(() => "unreachable" as const)
        : "ok";
      state = health;
      if (health === "ok") {
        const g = await provider.groups().catch(() => null);
        const { MARKETING_LOCALES } = await import("@/lib/marketing/provider");
        groups = g ? Object.fromEntries(MARKETING_LOCALES.map((l) => [l, Boolean(g[l])])) : null;
      }
    }
    return { provider: provider.name, state, groups, overview };
  });

export const adminMarketingAction = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .inputValidator((i: unknown) =>
    z
      .object({ action: z.enum(["ensure_groups", "sync_now"]) })
      .strict()
      .parse(i),
  )
  .handler(async ({ context, data }) => {
    const session = await resolveAdmin(context as unknown as Ctx);
    const { getMarketingProvider } = await import("@/lib/marketing/sender.server");
    const provider = getMarketingProvider();
    if (provider.state !== "ok") return { state: "not_configured" as const };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await (supabaseAdmin as Db).from("admin_audit_logs").insert({
      admin_user_id: session.userId,
      action: `marketing_${data.action}`,
      target_user_id: null,
      metadata: { provider: provider.name },
    });
    if (data.action === "ensure_groups") {
      const g = await provider.ensureGroups();
      if (!g) return { state: "unreachable" as const };
      return { state: "ok" as const, groups: Object.keys(g).length };
    }
    const { runMarketingSync } = await import("@/lib/marketing/marketingSync.server");
    const r = await runMarketingSync(supabaseAdmin as Db, provider, 100);
    return r.state === "ok" ? { state: "ok" as const, done: r.done, retry: r.retry } : r;
  });
