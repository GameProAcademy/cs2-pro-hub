import { useQuery } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";

import { AdminShell } from "@/components/admin/AdminShell";
import { UserDetailDialog } from "@/components/admin/UserDetailDialog";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";
import { getAdminUserDetail } from "@/lib/admin.functions";

/**
 * VGL Admin 1.0 — administrative profile of one user as a full page.
 *
 * Same data (`getAdminUserDetail`, server-authorised), same actions and the same confirmation
 * dialogs as the former modal; only the presentation changes. The URL is shareable.
 */
export const Route = createFileRoute("/_authenticated/admin/users_/$userId")({
  head: () => ({
    meta: [
      { title: "Usuário — Administração CS2 PRO INSIGHTS" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: AdminUserPage,
});

function AdminUserPage() {
  const t = useT();
  const { adminSession } = Route.useRouteContext();
  const { userId } = Route.useParams();
  const navigate = useNavigate();
  // Shares the cache with the detail view below: only used to name the breadcrumb.
  const detail = useQuery({
    queryKey: ["admin", "user", userId],
    queryFn: () => getAdminUserDetail({ data: { userId } }),
  });
  const profile = detail.data?.profile as
    | { display_name: string | null; nickname: string | null; email: string | null }
    | undefined;
  const name = profile ? profile.display_name || profile.nickname || profile.email : null;

  return (
    <AdminShell session={adminSession} trail={name ?? t("adminx.users.profile")}>
      <Button
        variant="ghost"
        size="sm"
        className="-ml-2 gap-2 text-muted-foreground"
        onClick={() => void navigate({ to: "/admin/users", search: {} })}
      >
        <ArrowLeft className="size-4" aria-hidden />
        {t("adminx.users.back")}
      </Button>
      <UserDetailDialog
        variant="page"
        userId={userId}
        session={adminSession}
        onClose={() => void navigate({ to: "/admin/users", search: {} })}
      />
    </AdminShell>
  );
}
