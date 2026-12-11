import { BansList, DeletedAccountsList } from "@/components/admin/AccountLifecyclePanel";
import { InactivitySettingsPanel } from "@/components/admin/InactivitySettingsPanel";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Plus,
  Search,
  ShieldCheck,
  UserCheck,
  UserPlus,
  UserX,
  Users,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { AdminPanel, AdminSkeleton } from "@/components/admin/AdminKit";
import { AdminShell } from "@/components/admin/AdminShell";
import { RoleBadge, StatusBadge } from "@/components/admin/UserBadges";
import { CreateUserDialog } from "@/components/admin/CreateUserDialog";
import { PageHeader } from "@/components/common/PageHeader";
import { EmptyState, ErrorState } from "@/components/common/States";
import { UserAvatar } from "@/components/common/UserAvatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useI18n, useT, type TranslationKey } from "@/i18n";
import {
  bulkSetAdminUserStatus,
  listAdminUsers,
  type AccountStatus,
  type AdminRole,
  type AdminUserSort,
} from "@/lib/admin.functions";
import { cn } from "@/lib/utils";
import {
  PAGE_SIZES,
  WINDOWS,
  validateUsersSearch,
  type UsersSearch,
} from "@/components/admin/usersSearch";

/**
 * VGL Admin 1.0 — user management.
 *
 * Every control maps to a real server-side parameter of `listAdminUsers` (search, role,
 * status, sign-up window, sort, direction, page, page size) and lives in the URL, so a filtered
 * view can be shared, bookmarked and reached from the sidebar shortcuts. Bulk changes keep the
 * FASE 2.5.1/2.5.2 rules: players only, explicit confirmation, honest per-user outcome.
 */
export const Route = createFileRoute("/_authenticated/admin/users")({
  validateSearch: validateUsersSearch,
  head: () => ({
    meta: [
      { title: "Usuários — Administração CS2 PRO INSIGHTS" },
      {
        name: "description",
        content: "Gestão de contas, roles e status dos usuários do CS2 PRO INSIGHTS.",
      },
      { property: "og:title", content: "Usuários — Administração CS2 PRO INSIGHTS" },
      { property: "og:description", content: "Busca, filtros e edição segura de usuários." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: AdminUsersPage,
});

/** "há 3 dias" style label + the exact date in the title. */
function useRelative() {
  const { intlTag } = useI18n();
  return useMemo(() => {
    const rtf = new Intl.RelativeTimeFormat(intlTag, { numeric: "auto" });
    const full = new Intl.DateTimeFormat(intlTag, { dateStyle: "short", timeStyle: "short" });
    return (iso: string) => {
      const diff = (new Date(iso).getTime() - Date.now()) / 1000;
      const abs = Math.abs(diff);
      const [v, u]: [number, Intl.RelativeTimeFormatUnit] =
        abs < 3600
          ? [Math.round(diff / 60), "minute"]
          : abs < 86400
            ? [Math.round(diff / 3600), "hour"]
            : abs < 86400 * 45
              ? [Math.round(diff / 86400), "day"]
              : [Math.round(diff / (86400 * 30)), "month"];
      return { label: rtf.format(v, u), title: full.format(new Date(iso)) };
    };
  }, [intlTag]);
}

const QUICK: Array<{
  id: string;
  labelKey: TranslationKey;
  icon: typeof Users;
  search: Pick<UsersSearch, "status" | "role" | "since">;
}> = [
  { id: "all", labelKey: "adminx.users.quick.all", icon: Users, search: {} },
  {
    id: "active",
    labelKey: "adminx.users.quick.active",
    icon: UserCheck,
    search: { status: "active", role: "player" },
  },
  {
    id: "inactive",
    labelKey: "adminx.users.quick.inactive",
    icon: UserX,
    search: { status: "inactive" },
  },
  {
    id: "admins",
    labelKey: "adminx.users.quick.admins",
    icon: ShieldCheck,
    search: { role: "admin_master" },
  },
  { id: "new", labelKey: "adminx.users.quick.new", icon: UserPlus, search: { since: 7 } },
];

function AdminUsersPage() {
  const t = useT();
  const { intlTag } = useI18n();
  const { adminSession } = Route.useRouteContext();
  const search = Route.useSearch();
  const navigate = useNavigate({ from: "/admin/users" });
  const relative = useRelative();
  const dayFormat = new Intl.DateTimeFormat(intlTag, { dateStyle: "short" });

  const page = search.page ?? 1;
  const size = search.size ?? 20;
  const sort = search.sort ?? "created_at";
  const dir = search.dir ?? (sort === "display_name" || sort === "email" ? "asc" : "desc");

  // The text box is local and debounced into the URL (the server does the matching).
  const [text, setText] = useState(search.q ?? "");
  useEffect(() => setText(search.q ?? ""), [search.q]);
  useEffect(() => {
    const id = window.setTimeout(() => {
      const q = text.trim();
      if (q !== (search.q ?? ""))
        void navigate({
          search: (s) => ({ ...s, q: q || undefined, page: undefined }),
          replace: true,
        });
    }, 300);
    return () => window.clearTimeout(id);
  }, [text, search.q, navigate]);

  const set = (patch: Partial<UsersSearch>) =>
    void navigate({ search: (s) => ({ ...s, ...patch, page: patch.page }) });

  const [creating, setCreating] = useState(search.create === 1);
  const [checked, setChecked] = useState<string[]>([]);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkSummary, setBulkSummary] = useState<string | null>(null);
  const [bulkConfirm, setBulkConfirm] = useState<AccountStatus | null>(null);

  const users = useQuery({
    queryKey: ["admin", "users", { ...search, page, size, sort, dir, create: undefined }],
    queryFn: () =>
      listAdminUsers({
        data: {
          search: search.q ?? "",
          role: search.role ?? "all",
          status: search.status ?? "all",
          page,
          pageSize: size,
          sort,
          dir,
          ...(search.since ? { createdSinceDays: search.since } : {}),
        },
      }),
    placeholderData: keepPreviousData,
  });

  const rows = users.data?.rows ?? [];
  const selectableIds = rows.filter((row) => row.role === "player").map((row) => row.id);
  const selectedOnPage = checked.filter((id) => selectableIds.includes(id));
  const allSelected = selectableIds.length > 0 && selectedOnPage.length === selectableIds.length;
  const someSelected = selectedOnPage.length > 0 && !allSelected;

  function toggleOne(id: string) {
    setBulkSummary(null);
    setChecked((current) =>
      current.includes(id) ? current.filter((value) => value !== id) : [...current, id],
    );
  }
  function toggleAll() {
    setBulkSummary(null);
    setChecked(allSelected ? [] : selectableIds);
  }
  async function runBulk(status: AccountStatus) {
    if (selectedOnPage.length === 0) return;
    setBulkConfirm(null);
    setBulkBusy(true);
    setBulkSummary(null);
    try {
      const result = await bulkSetAdminUserStatus({ data: { userIds: selectedOnPage, status } });
      // Honest, per-outcome summary — never a blanket "success".
      setBulkSummary(
        `${result.applied} ${t("admin.bulk.applied")} · ${result.skipped} ${t("admin.bulk.skipped")} · ${result.failed} ${t("admin.bulk.failed")}`,
      );
      setChecked([]);
      await users.refetch();
    } catch {
      setBulkSummary(t("admin.bulk.limitExceeded"));
    } finally {
      setBulkBusy(false);
    }
  }

  const total = users.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / size));
  const dash = t("admin.value.none");
  const filtered = Boolean(search.q || search.role || search.status || search.since);
  const activeQuick = QUICK.find(
    (q) =>
      (q.search.status ?? undefined) === search.status &&
      (q.search.role ?? undefined) === search.role &&
      (q.search.since ?? undefined) === search.since,
  )?.id;
  const firstRow = total === 0 ? 0 : (page - 1) * size + 1;
  const lastRow = Math.min(total, page * size);

  function SortHeader({ col, label }: { col: AdminUserSort; label: string }) {
    const on = sort === col;
    const Icon = !on ? ArrowUpDown : dir === "asc" ? ArrowUp : ArrowDown;
    return (
      <th
        className="px-3 py-2.5"
        aria-sort={on ? (dir === "asc" ? "ascending" : "descending") : "none"}
      >
        <button
          type="button"
          onClick={() =>
            set({
              sort: col,
              dir: on
                ? dir === "asc"
                  ? "desc"
                  : "asc"
                : col === "display_name" || col === "email"
                  ? "asc"
                  : "desc",
            })
          }
          className={cn(
            "inline-flex items-center gap-1 rounded-sm uppercase outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
            on && "text-foreground",
          )}
          data-sort={col}
        >
          {label}
          <Icon className={cn("size-3.5", on ? "text-primary" : "opacity-50")} aria-hidden />
        </button>
      </th>
    );
  }

  return (
    <AdminShell session={adminSession}>
      <PageHeader
        eyebrow={t("adminx.group.users")}
        title={t("admin.users.title")}
        description={t("adminx.users.subtitle")}
        actions={
          <Button className="gap-2" onClick={() => setCreating(true)}>
            <Plus className="size-4" aria-hidden />
            {t("admin.action.createUser")}
          </Button>
        }
      />

      {/* 2026-12-10: inactivity reminders + 30-day deactivation, one switch. */}
      <InactivitySettingsPanel />

      {/* Quick views: each is a real server filter. */}
      <div className="flex flex-wrap gap-2" role="group" aria-label={t("adminx.users.quick.label")}>
        {QUICK.map((q) => (
          <Button
            key={q.id}
            type="button"
            size="sm"
            variant={activeQuick === q.id ? "default" : "outline"}
            className="gap-2"
            aria-pressed={activeQuick === q.id}
            onClick={() =>
              void navigate({
                search: (s) => ({
                  q: s.q,
                  sort: s.sort,
                  dir: s.dir,
                  size: s.size,
                  ...q.search,
                }),
              })
            }
            data-users-quick={q.id}
          >
            <q.icon className="size-4" aria-hidden />
            {t(q.labelKey)}
          </Button>
        ))}
      </div>

      <AdminPanel bodyClassName="p-0" data-users-panel>
        {/* Filter bar */}
        <div className="grid gap-3 border-b border-border/80 p-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))_auto] lg:items-end">
          <div className="sm:col-span-2 lg:col-span-1">
            <Label htmlFor="users-search" className="mb-1 block text-xs text-muted-foreground">
              {t("adminx.users.searchLabel")}
            </Label>
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden
              />
              <Input
                id="users-search"
                value={text}
                placeholder={t("admin.filter.searchPlaceholder")}
                onChange={(e) => setText(e.target.value)}
                className="pl-9"
                data-users-search
              />
            </div>
          </div>
          <div>
            <Label htmlFor="role-filter" className="mb-1 block text-xs text-muted-foreground">
              {t("admin.filter.role")}
            </Label>
            <select
              id="role-filter"
              value={search.role ?? "all"}
              onChange={(e) =>
                set({ role: e.target.value === "all" ? undefined : (e.target.value as AdminRole) })
              }
              className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
            >
              <option value="all">{t("admin.filter.all")}</option>
              <option value="player">{t("admin.role.player")}</option>
              <option value="admin_master">{t("admin.role.admin_master")}</option>
            </select>
          </div>
          <div>
            <Label htmlFor="status-filter" className="mb-1 block text-xs text-muted-foreground">
              {t("admin.filter.status")}
            </Label>
            <select
              id="status-filter"
              value={search.status ?? "all"}
              onChange={(e) =>
                set({
                  status: e.target.value === "all" ? undefined : (e.target.value as AccountStatus),
                })
              }
              className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
            >
              <option value="all">{t("admin.filter.all")}</option>
              <option value="active">{t("admin.status.active")}</option>
              <option value="inactive">{t("admin.status.inactive")}</option>
            </select>
          </div>
          <div>
            <Label htmlFor="since-filter" className="mb-1 block text-xs text-muted-foreground">
              {t("adminx.users.since")}
            </Label>
            <select
              id="since-filter"
              value={search.since ?? "all"}
              onChange={(e) =>
                set({
                  since:
                    e.target.value === "all"
                      ? undefined
                      : (Number(e.target.value) as UsersSearch["since"]),
                })
              }
              className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
            >
              <option value="all">{t("adminx.users.sinceAny")}</option>
              {WINDOWS.map((d) => (
                <option key={d} value={d}>
                  {t("adminx.users.sinceDays").replace("{n}", String(d))}
                </option>
              ))}
            </select>
          </div>
          <Button
            type="button"
            variant="ghost"
            className="gap-1.5 text-muted-foreground"
            disabled={!filtered}
            onClick={() => {
              setText("");
              void navigate({ search: (s) => ({ sort: s.sort, dir: s.dir, size: s.size }) });
            }}
            data-users-clear
          >
            <X className="size-4" aria-hidden />
            {t("adminx.users.clear")}
          </Button>
        </div>

        {/* Bulk bar */}
        {selectedOnPage.length > 0 || bulkSummary ? (
          <div
            className="flex flex-wrap items-center gap-3 border-b border-border/80 bg-primary/[0.05] px-3 py-2.5"
            data-users-bulk
          >
            <span className="font-mono text-xs uppercase tracking-wider text-foreground">
              {`${selectedOnPage.length} ${t("admin.bulk.selected")}`}
            </span>
            <Button
              size="sm"
              variant="outline"
              disabled={bulkBusy || selectedOnPage.length === 0}
              onClick={() => setBulkConfirm("active")}
            >
              {t("admin.bulk.activate")}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={bulkBusy || selectedOnPage.length === 0}
              onClick={() => setBulkConfirm("inactive")}
            >
              {t("admin.bulk.deactivate")}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setChecked([])}>
              {t("admin.bulk.clear")}
            </Button>
            {bulkConfirm ? (
              <div
                role="alertdialog"
                aria-label={t("admin.bulk.confirm")}
                className="flex w-full flex-wrap items-center gap-2 rounded-md border border-warning/40 bg-warning/10 p-2"
              >
                <span className="text-xs text-foreground">
                  {t(
                    bulkConfirm === "active"
                      ? "admin.bulk.confirmActivate"
                      : "admin.bulk.confirmDeactivate",
                  ).replace("{count}", String(selectedOnPage.length))}
                </span>
                <Button
                  size="sm"
                  variant={bulkConfirm === "active" ? "default" : "destructive"}
                  disabled={bulkBusy}
                  onClick={() => void runBulk(bulkConfirm)}
                >
                  {t("admin.bulk.confirm")}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={bulkBusy}
                  onClick={() => setBulkConfirm(null)}
                >
                  {t("admin.bulk.cancel")}
                </Button>
              </div>
            ) : null}
            {bulkSummary ? (
              <span className="font-mono text-xs text-muted-foreground" role="status">
                {bulkSummary}
              </span>
            ) : null}
          </div>
        ) : null}

        {users.isLoading ? (
          <div className="space-y-2 p-3" aria-busy="true" aria-label={t("common.loading")}>
            {[0, 1, 2, 3, 4].map((i) => (
              <AdminSkeleton key={i} className="h-12" />
            ))}
          </div>
        ) : users.isError ? (
          <div className="p-4">
            <ErrorState
              title={t("common.errorTitle")}
              description={t("admin.error.generic")}
              onRetry={() => void users.refetch()}
            />
          </div>
        ) : rows.length === 0 ? (
          <div className="p-4">
            <EmptyState
              title={t(filtered ? "adminx.users.noMatch" : "common.emptyTitle")}
              description={t(filtered ? "adminx.users.noMatchHint" : "admin.empty.users")}
            />
          </div>
        ) : (
          <div className={cn(users.isFetching && "opacity-70 transition-opacity")}>
            {/* Desktop table */}
            <div className="hidden overflow-x-auto lg:block">
              <table className="w-full text-sm" data-users-table>
                <thead className="bg-secondary/40">
                  <tr className="text-left font-mono text-xs uppercase tracking-[0.14em] text-muted-foreground">
                    <th className="w-10 px-3 py-2.5">
                      <input
                        type="checkbox"
                        aria-label={t("admin.bulk.selectAll")}
                        checked={allSelected}
                        ref={(node) => {
                          if (node) node.indeterminate = someSelected;
                        }}
                        onChange={toggleAll}
                        className="size-4 accent-primary"
                      />
                    </th>
                    <SortHeader col="display_name" label={t("adminx.users.col.user")} />
                    <SortHeader col="email" label={t("admin.table.email")} />
                    <th className="px-3 py-2.5">{t("admin.table.role")}</th>
                    <th className="px-3 py-2.5">{t("admin.table.status")}</th>
                    <SortHeader col="created_at" label={t("admin.table.createdAt")} />
                    <SortHeader col="last_login_at" label={t("admin.table.lastLogin")} />
                    <th className="px-3 py-2.5 text-right">{t("admin.table.actions")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70">
                  {rows.map((user) => {
                    const seen = user.last_login_at ? relative(user.last_login_at) : null;
                    return (
                      <tr
                        key={user.id}
                        className="group transition-colors hover:bg-secondary/40"
                        data-user-row={user.id}
                      >
                        <td className="px-3 py-2">
                          <input
                            type="checkbox"
                            aria-label={t("admin.bulk.select")}
                            // Administrator accounts are never bulk-mutable.
                            disabled={user.role !== "player"}
                            checked={checked.includes(user.id)}
                            onChange={() => toggleOne(user.id)}
                            className="size-4 accent-primary"
                          />
                        </td>
                        <td className="px-3 py-2">
                          <Link
                            to="/admin/users/$userId"
                            params={{ userId: user.id }}
                            className="flex min-w-0 items-center gap-3 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <UserAvatar
                              source={user.avatar_url}
                              name={user.display_name ?? user.nickname}
                              size={36}
                            />
                            <span className="min-w-0">
                              <span className="block truncate font-medium text-foreground group-hover:text-primary">
                                {user.display_name || user.nickname || dash}
                              </span>
                              <span className="block truncate font-mono text-xs text-muted-foreground">
                                {user.nickname ? `@${user.nickname}` : dash}
                                {user.country ? ` · ${user.country}` : ""}
                              </span>
                            </span>
                          </Link>
                        </td>
                        <td className="max-w-[16rem] truncate px-3 py-2 text-muted-foreground">
                          {user.email || dash}
                        </td>
                        <td className="px-3 py-2">
                          <RoleBadge role={user.role} />
                        </td>
                        <td className="px-3 py-2">
                          <StatusBadge status={user.status} />
                        </td>
                        <td className="px-3 py-2 font-mono text-xs text-muted-foreground">
                          {dayFormat.format(new Date(user.created_at))}
                        </td>
                        <td className="px-3 py-2 text-xs text-muted-foreground">
                          {seen ? (
                            <time dateTime={user.last_login_at ?? undefined} title={seen.title}>
                              {seen.label}
                            </time>
                          ) : (
                            t("admin.value.never")
                          )}
                        </td>
                        <td className="px-3 py-2 text-right">
                          <Button asChild size="sm" variant="outline" className="gap-1">
                            <Link to="/admin/users/$userId" params={{ userId: user.id }}>
                              {t("admin.action.view")}
                              <ChevronRight className="size-3.5" aria-hidden />
                            </Link>
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile / tablet cards */}
            <ul className="divide-y divide-border/70 lg:hidden">
              {rows.map((user) => {
                const seen = user.last_login_at ? relative(user.last_login_at) : null;
                return (
                  <li key={user.id} className="flex items-start gap-3 p-3" data-user-row={user.id}>
                    <input
                      type="checkbox"
                      aria-label={t("admin.bulk.select")}
                      disabled={user.role !== "player"}
                      checked={checked.includes(user.id)}
                      onChange={() => toggleOne(user.id)}
                      className="mt-3 size-4 shrink-0 accent-primary"
                    />
                    <Link
                      to="/admin/users/$userId"
                      params={{ userId: user.id }}
                      className="flex min-w-0 flex-1 items-start gap-3 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <UserAvatar
                        source={user.avatar_url}
                        name={user.display_name ?? user.nickname}
                        size={40}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-foreground">
                          {user.display_name || user.nickname || dash}
                        </span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {user.email || dash}
                        </span>
                        <span className="mt-2 flex flex-wrap items-center gap-2">
                          <StatusBadge status={user.status} />
                          <RoleBadge role={user.role} />
                        </span>
                        <span className="mt-2 block font-mono text-xs text-muted-foreground">
                          {`${t("admin.table.createdAt")}: ${dayFormat.format(new Date(user.created_at))} · ${t("admin.table.lastLogin")}: ${seen ? seen.label : t("admin.value.never")}`}
                        </span>
                      </span>
                      <ChevronRight
                        className="mt-3 size-4 shrink-0 text-muted-foreground"
                        aria-hidden
                      />
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        {/* Pagination */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/80 px-3 py-2.5">
          <p className="font-mono text-xs text-muted-foreground" data-users-range>
            {t("adminx.users.range")
              .replace("{from}", String(firstRow))
              .replace("{to}", String(lastRow))
              .replace("{total}", String(total))}
          </p>
          <div className="flex items-center gap-2">
            <Label htmlFor="page-size" className="text-xs text-muted-foreground">
              {t("adminx.users.perPage")}
            </Label>
            <select
              id="page-size"
              value={size}
              onChange={(e) => set({ size: Number(e.target.value) as UsersSearch["size"] })}
              className="h-9 rounded-md border border-input bg-background px-2 text-sm"
            >
              {PAGE_SIZES.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
            <Button
              size="sm"
              variant="outline"
              disabled={page <= 1}
              onClick={() => set({ page: page - 1 > 1 ? page - 1 : undefined })}
              aria-label={t("admin.pagination.prev")}
            >
              <ChevronLeft className="size-4" aria-hidden />
            </Button>
            <span className="font-mono text-xs text-muted-foreground">{`${page} / ${pages}`}</span>
            <Button
              size="sm"
              variant="outline"
              disabled={page >= pages}
              onClick={() => set({ page: page + 1 })}
              aria-label={t("admin.pagination.next")}
            >
              <ChevronRight className="size-4" aria-hidden />
            </Button>
          </div>
        </div>
      </AdminPanel>

      {/* Missão 3 (F2): bans and deleted accounts (minimized) */}
      <div className="grid gap-4 xl:grid-cols-2">
        <BansList />
        <DeletedAccountsList />
      </div>

      {creating ? (
        <CreateUserDialog
          onClose={() => {
            setCreating(false);
            if (search.create)
              void navigate({ search: (s) => ({ ...s, create: undefined }), replace: true });
          }}
        />
      ) : null}
    </AdminShell>
  );
}
