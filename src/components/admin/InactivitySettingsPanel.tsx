/**
 * Admin → Gestão de usuários → Configurações (2026-12-10): ONE switch for the inactivity
 * lifecycle — reminder e-mails at 7/14/21/28 days without access and deactivation at 30 days.
 * Saved server-side (master administrator only, audited).
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Settings2 } from "lucide-react";

import { AdminPanel } from "@/components/admin/AdminKit";
import { Switch } from "@/components/ui/switch";
import { useT, type TranslationKey } from "@/i18n";
import { adminGetLifecycleSettings, adminSetLifecycleSettings } from "@/lib/admin.functions";

const tk = (k: string) => k as TranslationKey;
const KEY = ["admin", "lifecycle-settings"] as const;

export function InactivitySettingsPanel() {
  const t = useT();
  const qc = useQueryClient();
  const settings = useQuery({ queryKey: KEY, queryFn: () => adminGetLifecycleSettings() });
  const save = useMutation({
    mutationFn: (inactivityEnabled: boolean) =>
      adminSetLifecycleSettings({ data: { inactivityEnabled } }),
    onSuccess: (data) => qc.setQueryData(KEY, data),
  });
  const enabled = save.isPending ? save.variables : settings.data?.inactivityEnabled;

  return (
    <AdminPanel title={t(tk("m3.admin.settings.title"))} icon={Settings2} data-lifecycle-settings>
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-1">
          <label htmlFor="inactivity-switch" className="text-sm font-medium text-foreground">
            {t(tk("m3.admin.settings.inactivity.label"))}
          </label>
          <p className="text-sm text-muted-foreground">
            {t(tk("m3.admin.settings.inactivity.help"))}
          </p>
          {settings.isError || save.isError ? (
            <p className="text-sm text-destructive" role="alert">
              {t("admin.error.generic")}
            </p>
          ) : null}
        </div>
        <Switch
          id="inactivity-switch"
          checked={enabled === true}
          disabled={settings.isPending || save.isPending || settings.isError}
          onCheckedChange={(v) => save.mutate(v)}
          aria-label={t(tk("m3.admin.settings.inactivity.label"))}
        />
      </div>
      <p className="mt-2 text-xs text-muted-foreground" data-lifecycle-state>
        {enabled === undefined
          ? ""
          : t(tk(enabled ? "m3.admin.settings.inactivity.on" : "m3.admin.settings.inactivity.off"))}
      </p>
    </AdminPanel>
  );
}
