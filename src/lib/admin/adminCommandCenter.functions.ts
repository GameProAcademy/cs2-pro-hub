/**
 * Missão 3 (Frente 3) — Command Center reads/writes for the admin master: team numbers and
 * pending actions, and the administrator e-mail alert settings. Authorization is enforced by
 * the database (is_admin_master(auth.uid()) inside each RPC) and by resolveAdmin here.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { resolveAdmin, type Ctx } from "@/lib/admin.functions";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

export interface CommandCenterTeams {
  active: number;
  suspended: number;
  archived: number;
  members: number;
  published: number;
  pendingRequests: number;
  oldestPendingAt: string | null;
  teamDemos7d: number;
  projected7d: number;
  problemReports24h: number;
}

export interface AdminAlertSettings {
  recipient: string;
  enabled: boolean;
  updatedAt: string;
}

export const getCommandCenterTeams = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<CommandCenterTeams> => {
    await resolveAdmin(context as unknown as Ctx);
    const { data, error } = await (context.supabase as Db).rpc("admin_command_center_teams");
    if (error || !data) throw new Error("ADMIN_UNAVAILABLE");
    const n = (k: string) => Number((data as Record<string, unknown>)[k] ?? 0);
    return {
      active: n("active"),
      suspended: n("suspended"),
      archived: n("archived"),
      members: n("members"),
      published: n("published"),
      pendingRequests: n("pendingRequests"),
      oldestPendingAt:
        ((data as Record<string, unknown>)["oldestPendingAt"] as string | null) ?? null,
      teamDemos7d: n("teamDemos7d"),
      projected7d: n("projected7d"),
      problemReports24h: n("problemReports24h"),
    };
  });

export const getAdminAlertSettings = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<AdminAlertSettings> => {
    await resolveAdmin(context as unknown as Ctx);
    const { data, error } = await (context.supabase as Db).rpc("admin_get_alert_settings");
    if (error || !data) throw new Error("ADMIN_UNAVAILABLE");
    return data as AdminAlertSettings;
  });

export const setAdminAlertSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({ recipient: z.string().trim().toLowerCase().email().max(200), enabled: z.boolean() })
      .strict()
      .parse(input),
  )
  .handler(async ({ context, data }): Promise<AdminAlertSettings> => {
    await resolveAdmin(context as unknown as Ctx);
    const { data: out, error } = await (context.supabase as Db).rpc("admin_set_alert_settings", {
      _recipient: data.recipient,
      _enabled: data.enabled,
    });
    if (error || !out) throw new Error("ADMIN_OPERATION_FAILED");
    return out as AdminAlertSettings;
  });
