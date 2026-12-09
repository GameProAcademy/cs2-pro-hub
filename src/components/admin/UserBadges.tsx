import { ShieldCheck } from "lucide-react";

import { useT } from "@/i18n";
import type { AccountStatus, AdminRole } from "@/lib/admin.functions";
import { cn } from "@/lib/utils";

/** VGL Admin 1.0 — account status and role badges (text + dot/icon, never colour alone). */
export function StatusBadge({ status }: { status: AccountStatus }) {
  const t = useT();
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-sm border px-2 py-0.5 font-mono text-xs uppercase tracking-wider",
        status === "active"
          ? "border-success/35 bg-success/10 text-success"
          : // Missão 3 (F2): inactive accounts carry an orange tag
            "border-warning/50 bg-warning/15 text-warning",
      )}
      data-user-status={status}
    >
      <span
        aria-hidden
        className={cn(
          "size-1.5 rounded-full",
          status === "active" ? "bg-success" : "bg-warning",
        )}
      />
      {t(`admin.status.${status}`)}
    </span>
  );
}

export function RoleBadge({ role }: { role: AdminRole }) {
  const t = useT();
  return role === "admin_master" ? (
    <span
      className="inline-flex items-center gap-1 rounded-sm border border-primary/40 bg-primary/10 px-2 py-0.5 font-mono text-xs uppercase tracking-wider text-primary"
      data-user-role={role}
    >
      <ShieldCheck className="size-3.5" aria-hidden />
      {t("admin.role.admin_master")}
    </span>
  ) : (
    <span className="text-sm text-foreground" data-user-role={role}>
      {t("admin.role.player")}
    </span>
  );
}
