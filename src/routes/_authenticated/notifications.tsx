import { createFileRoute } from "@tanstack/react-router";

import { PageHeader } from "@/components/common/PageHeader";
import { AppShell } from "@/components/layout/AppShell";
import { NotificationCenter } from "@/components/notifications/NotificationComponents";
import { useT } from "@/i18n";

export const Route = createFileRoute("/_authenticated/notifications")({
  head: () => ({ meta: [{ title: "Notificações — CS2 PRO AI COACH" }] }),
  component: NotificationsPage,
});

function NotificationsPage() {
  const t = useT();
  return (
    <AppShell>
      <div className="space-y-6">
        <PageHeader title={t("notify.title")} description={t("notify.description")} />
        {/* Mission 2: the notification cards take the full width. The preferences box is not
            shown (its storage, defaults and consent rules are unchanged on the server). */}
        <NotificationCenter />
      </div>
    </AppShell>
  );
}
