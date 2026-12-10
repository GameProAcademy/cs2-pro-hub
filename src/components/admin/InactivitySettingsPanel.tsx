/**
 * Admin → Gestão de usuários → Configurações (2026-12-10): TWO independent switches —
 * reminder e-mails at 7/14/21/28 days without access, and deactivation at 30 days. Saved
 * server-side (master administrator only, audited), each on its own.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Settings2 } from "lucide-react";

import { AdminPanel } from "@/components/admin/AdminKit";
import { Switch } from "@/components/ui/switch";
import { useT, type TranslationKey } from "@/i18n";
import {
  adminGetLifecycleSettings,
  adminSetLifecycleSettings,
  type LifecycleSettings,
} from "@/lib/admin.functions";

const tk = (k: string) => k as TranslationKey;
const KEY = ["admin", "lifecycle-settings"] as const;
type Field = "remindersEnabled" | "deactivationEnabled";

export function InactivitySettingsPanel() {
  const t = useT();
  const qc = useQueryClient();
  const settings = useQuery({ queryKey: KEY, queryFn: () => adminGetLifecycleSettings() });
  const save = useMutation({
    mutationFn: (change: Partial<Record<Field, boolean>>) =>
      adminSetLifecycleSettings({ data: change }),
    onSuccess: (data) => qc.setQueryData(KEY, data),
  });

  const row = (field: Field, id: string, prefix: string) => {
    const pending = save.isPending && save.variables?.[field] !== undefined;
    const value = pending
      ? save.variables?.[field]
      : (settings.data as LifecycleSettings | undefined)?.[field];
    return (
      <div
        className="flex items-start justify-between gap-4 py-3 first:pt-0 last:pb-0"
        data-lifecycle-row={id}
      >
        <div className="space-y-1">
          <label htmlFor={id} className="text-sm font-medium text-foreground">
            {t(tk(`${prefix}.label`))}
          </label>
          <p className="text-sm text-muted-foreground">{t(tk(`${prefix}.help`))}</p>
          <p className="text-xs text-muted-foreground" data-lifecycle-state={id}>
            {value === undefined ? "" : t(tk(value ? `${prefix}.on` : `${prefix}.off`))}
          </p>
        </div>
        <Switch
          id={id}
          checked={value === true}
          disabled={settings.isPending || save.isPending || settings.isError}
          onCheckedChange={(v) => save.mutate({ [field]: v })}
          aria-label={t(tk(`${prefix}.label`))}
        />
      </div>
    );
  };

  return (
    <AdminPanel title={t(tk("m3.admin.settings.title"))} icon={Settings2} data-lifecycle-settings>
      <div className="divide-y divide-border">
        {row("remindersEnabled", "reminders-switch", "m3.admin.settings.reminders")}
        {row("deactivationEnabled", "deactivation-switch", "m3.admin.settings.deactivation")}
      </div>
      {settings.isError || save.isError ? (
        <p className="mt-2 text-sm text-destructive" role="alert">
          {t("admin.error.generic")}
        </p>
      ) : null}
    </AdminPanel>
  );
}
