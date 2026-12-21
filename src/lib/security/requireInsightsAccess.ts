/**
 * GamePro paywall for CS2 INSIGHTS (server side). In mode 'open' (production today) it lets everyone with
 * an active account through; in mode 'gamepro' it requires the GamePro Pass (Core entitlement
 * cs2pro:all_access, active or grace) or the admin role — decided by the database
 * (`my_insights_access`), never by the client. A failed read never unlocks. Used IN ADDITION to the
 * existing account checks (requireActiveAccount / requireUploadAccess), never instead of them.
 */
import { createMiddleware } from "@tanstack/react-start";

import { requireActiveAccount } from "./requireActiveAccount";

export const PASS_REQUIRED_ERROR = "Forbidden: GamePro Pass required";

interface AccessRpc {
  rpc(fn: "my_insights_access"): PromiseLike<{ data: unknown; error: unknown }>;
}

export async function assertInsightsAccess(client: unknown): Promise<void> {
  let access: unknown = null;
  try {
    const { data, error } = await (client as AccessRpc).rpc("my_insights_access");
    access = error ? null : data;
  } catch {
    access = null;
  }
  if (access !== "granted") throw new Error(PASS_REQUIRED_ERROR);
}

/** Active account + Pass (AI Coach). Same session rule as requireActiveAccount. */
export const requireActiveAccountWithPass = createMiddleware({ type: "function" })
  .middleware([requireActiveAccount])
  .server(async ({ next, context }) => {
    await assertInsightsAccess(context.supabase);
    return next();
  });
