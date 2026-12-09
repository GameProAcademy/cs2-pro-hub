/**
 * Missão 3 (F4) — drains the marketing outbox into the configured provider (SERVER ONLY).
 * Not configured → returns `not_configured` and touches nothing (rows stay pending).
 */
import { toMarketingLocale, type MarketingProvider } from "@/lib/marketing/provider";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

export async function runMarketingSync(
  db: Db,
  provider: MarketingProvider,
  limit = 50,
): Promise<{ state: "not_configured" } | { state: "ok"; done: number; retry: number }> {
  if (provider.state !== "ok") return { state: "not_configured" };
  const { data, error } = await db.rpc("marketing_sync_claim", { _limit: limit });
  if (error) return { state: "ok", done: 0, retry: 0 };
  let done = 0;
  let retry = 0;
  for (const row of (data ?? []) as Array<{
    id: number;
    email: string;
    locale: string;
    first_name: string | null;
    event: "subscribe" | "unsubscribe" | "erase";
  }>) {
    const r =
      row.event === "subscribe"
        ? await provider.subscribe({
            email: row.email,
            firstName: row.first_name,
            locale: toMarketingLocale(row.locale),
          })
        : row.event === "unsubscribe"
          ? await provider.unsubscribe(row.email)
          : await provider.erase(row.email);
    const ok = r.ok;
    if (ok) done += 1;
    else retry += 1;
    await db.rpc("marketing_sync_result", {
      _id: row.id,
      _ok: ok,
      _error: ok ? null : "notConfigured" in r ? "NOT_CONFIGURED" : r.error,
    });
  }
  return { state: "ok", done, retry };
}
