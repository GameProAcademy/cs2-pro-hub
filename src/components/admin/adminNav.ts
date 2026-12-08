/**
 * VGL Admin 1.0 — information architecture of the administration (single source).
 *
 * Every entry points at a route that exists today; nothing here is a placeholder. The sidebar,
 * the breadcrumbs and the command palette all read this list, so a page is never reachable from
 * one and missing from another. `env` tells the operator what kind of tool a page is:
 *  - `prod`: reads or changes production data;
 *  - `diagnostic`: runs checks against production services (never a green light by itself);
 *  - `staging`: release staging / forensic tooling, never proof of production behaviour;
 *  - `lab`: synthetic laboratory behind a feature flag.
 */
import {
  Activity,
  Bell,
  BookOpen,
  Cpu,
  FileLock2,
  FlaskConical,
  History,
  LayoutDashboard,
  Mail,
  MemoryStick,
  ScrollText,
  ShieldCheck,
  UserCheck,
  UserX,
  Users,
  type LucideIcon,
} from "lucide-react";

import { FEATURES } from "@/config/app";
import type { TranslationKey } from "@/i18n";

export type AdminEnv = "prod" | "diagnostic" | "staging" | "lab";

export type AdminPath =
  | "/admin"
  | "/admin/notifications"
  | "/admin/users"
  | "/admin/pipeline"
  | "/admin/demo-e2e"
  | "/admin/r5-forensic"
  | "/admin/steam-history-probe"
  | "/admin/memory-lab"
  | "/admin/catalog"
  | "/admin/support"
  | "/admin/teams"
  | "/admin/audit";

export interface AdminNavItem {
  id: string;
  to: AdminPath;
  /** Optional users-list filter (the sidebar shortcuts are real filters, not separate pages). */
  search?: { status?: "active" | "inactive"; role?: "admin_master" | "player" };
  labelKey: TranslationKey;
  icon: LucideIcon;
  env: AdminEnv;
  /** Extra words the command palette matches (pt/en). */
  keywords?: string;
}

export interface AdminNavGroup {
  id: string;
  labelKey: TranslationKey;
  items: AdminNavItem[];
}

export const ADMIN_NAV: AdminNavGroup[] = [
  {
    id: "command",
    labelKey: "adminx.group.command",
    items: [
      {
        id: "overview",
        to: "/admin",
        labelKey: "adminx.nav.commandCenter",
        icon: LayoutDashboard,
        env: "prod",
        keywords: "overview visão geral dashboard inicio home",
      },
      {
        id: "notifications",
        to: "/admin/notifications",
        labelKey: "adminNotify.nav",
        icon: Bell,
        env: "prod",
        keywords: "campanhas campaigns notificações",
      },
    ],
  },
  {
    id: "users",
    labelKey: "adminx.group.users",
    items: [
      {
        id: "users-all",
        to: "/admin/users",
        labelKey: "adminx.nav.allUsers",
        icon: Users,
        env: "prod",
        keywords: "usuários users jogadores players contas accounts",
      },
      {
        id: "users-active",
        to: "/admin/users",
        search: { status: "active", role: "player" },
        labelKey: "adminx.nav.activePlayers",
        icon: UserCheck,
        env: "prod",
        keywords: "ativos active",
      },
      {
        id: "users-inactive",
        to: "/admin/users",
        search: { status: "inactive" },
        labelKey: "adminx.nav.inactiveUsers",
        icon: UserX,
        env: "prod",
        keywords: "inativos inactive desativados",
      },
      {
        id: "users-admins",
        to: "/admin/users",
        search: { role: "admin_master" },
        labelKey: "adminx.nav.admins",
        icon: ShieldCheck,
        env: "prod",
        keywords: "admin master administradores",
      },
    ],
  },
  {
    id: "operations",
    labelKey: "adminx.group.operations",
    items: [
      {
        id: "pipeline",
        to: "/admin/pipeline",
        labelKey: "pipeline.admin.title",
        icon: Cpu,
        env: "prod",
        keywords: "pipeline demos jobs fila queue parser processamento",
      },
      {
        id: "demo-e2e",
        to: "/admin/demo-e2e",
        labelKey: "admin.nav.demoE2E",
        icon: FlaskConical,
        env: "diagnostic",
        keywords: "e2e teste demo real preflight worker",
      },
    ],
  },
  {
    id: "engineering",
    labelKey: "adminx.group.engineering",
    items: [
      {
        id: "r5-forensic",
        to: "/admin/r5-forensic",
        labelKey: "admin.nav.r5Forensic",
        icon: FileLock2,
        env: "staging",
        keywords: "r5 forense forensic staging attestation canonical",
      },
      {
        id: "steam-probe",
        to: "/admin/steam-history-probe",
        labelKey: "steamprobe.nav",
        icon: History,
        env: "diagnostic",
        keywords: "steam match history sharing code probe",
      },
      ...(FEATURES.clientDemMemoryLab
        ? [
            {
              id: "memory-lab",
              to: "/admin/memory-lab" as const,
              labelKey: "admin.nav.memoryLab" as const,
              icon: MemoryStick,
              env: "lab" as const,
              keywords: "memory lab browser",
            },
          ]
        : []),
    ],
  },
  {
    id: "product",
    labelKey: "adminx.group.product",
    items: [
      {
        id: "catalog",
        to: "/admin/catalog",
        labelKey: "admin.nav.catalog",
        icon: BookOpen,
        env: "prod",
        keywords: "catálogo catalog cursos aulas lessons courses tutor",
      },
      {
        id: "teams",
        to: "/admin/teams",
        labelKey: "team.admin.nav",
        icon: Users,
        env: "prod",
        keywords: "times equipes teams equipas squads aprovação approval suspender",
      },
    ],
  },
  {
    id: "system",
    labelKey: "adminx.group.system",
    items: [
      {
        id: "support",
        to: "/admin/support",
        labelKey: "adminx.nav.support",
        icon: Mail,
        env: "prod",
        keywords: "email e-mail suporte support hostinger remetente",
      },
      {
        id: "audit",
        to: "/admin/audit",
        labelKey: "admin.nav.audit",
        icon: ScrollText,
        env: "prod",
        keywords: "audit auditoria log histórico",
      },
    ],
  },
];

export const ADMIN_ITEMS: AdminNavItem[] = ADMIN_NAV.flatMap((g) => g.items);

/** Group + item for a pathname (filtered shortcuts resolve to "All users"). */
export function adminLocation(
  pathname: string,
): { group: AdminNavGroup; item: AdminNavItem; detail: boolean } | null {
  const clean = pathname.replace(/\/+$/, "") || "/admin";
  for (const group of ADMIN_NAV)
    for (const item of group.items) {
      if (item.search) continue;
      if (clean === item.to) return { group, item, detail: false };
      if (item.to !== "/admin" && clean.startsWith(`${item.to}/`))
        return { group, item, detail: true };
    }
  return null;
}

/** A users shortcut is active only when the list carries exactly its filter. */
export function isShortcutActive(
  item: AdminNavItem,
  search: { status?: string | undefined; role?: string | undefined },
): boolean {
  if (!item.search) return false;
  return (
    (item.search.status ?? undefined) === (search.status || undefined) &&
    (item.search.role ?? undefined) === (search.role || undefined)
  );
}

export function adminEnvironment(hostname: string | null): "production" | "preview" | "local" {
  if (!hostname) return "production";
  if (hostname === "gamepro.network" || hostname === "www.gamepro.network") return "production";
  if (hostname === "localhost" || hostname === "127.0.0.1") return "local";
  return "preview";
}
