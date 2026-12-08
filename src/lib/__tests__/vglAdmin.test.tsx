import { readFileSync } from "node:fs";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { HealthPill, KpiTile, worstHealth } from "@/components/admin/AdminKit";
import {
  ADMIN_ITEMS,
  ADMIN_NAV,
  adminEnvironment,
  adminLocation,
  isShortcutActive,
} from "@/components/admin/adminNav";
import { validateUsersSearch } from "@/components/admin/usersSearch";
import { I18nProvider } from "@/i18n";
import { dictionaries, type Locale } from "@/i18n/config";

const read = (p: string) => readFileSync(p, "utf8");
const LOCALES: Locale[] = ["pt-BR", "en", "es", "fr", "pt-PT"];

describe("VGL Admin 1.0 — navigation model", () => {
  it("every entry points at a route that exists (no placeholder pages)", () => {
    const tree = read("src/routeTree.gen.ts");
    for (const item of ADMIN_ITEMS) {
      const route = item.to === "/admin" ? "/_authenticated/admin/" : `/_authenticated${item.to}`;
      expect(tree, item.id).toContain(`'${route}'`);
    }
    expect(new Set(ADMIN_ITEMS.map((i) => i.id)).size).toBe(ADMIN_ITEMS.length);
  });

  it("keeps every former tool reachable (E2E, R5, Steam probe, catalog, audit, notifications)", () => {
    const paths = ADMIN_ITEMS.map((i) => i.to);
    for (const p of [
      "/admin",
      "/admin/users",
      "/admin/pipeline",
      "/admin/demo-e2e",
      "/admin/r5-forensic",
      "/admin/catalog",
      "/admin/steam-history-probe",
      "/admin/notifications",
      "/admin/audit",
      "/admin/support",
    ])
      expect(paths).toContain(p);
    // staging / diagnostic tools are labelled as such, never as production
    expect(ADMIN_ITEMS.find((i) => i.id === "r5-forensic")?.env).toBe("staging");
    expect(ADMIN_ITEMS.find((i) => i.id === "demo-e2e")?.env).toBe("diagnostic");
  });

  it("resolves breadcrumbs, the user page and the users shortcuts", () => {
    expect(adminLocation("/admin")?.item.id).toBe("overview");
    expect(adminLocation("/admin/pipeline")?.group.id).toBe("operations");
    const detail = adminLocation("/admin/users/123");
    expect(detail?.item.id).toBe("users-all");
    expect(detail?.detail).toBe(true);
    const active = ADMIN_ITEMS.find((i) => i.id === "users-active")!;
    expect(isShortcutActive(active, { status: "active", role: "player" })).toBe(true);
    expect(isShortcutActive(active, { status: "active" })).toBe(false);
  });

  it("names the environment from the host", () => {
    expect(adminEnvironment("gamepro.network")).toBe("production");
    expect(adminEnvironment("id-preview--x.lovable.app")).toBe("preview");
    expect(adminEnvironment("localhost")).toBe("local");
  });

  it("the shell no longer navigates by horizontal scrolling", () => {
    const shell = read("src/components/admin/AdminShell.tsx");
    expect(shell).not.toMatch(/overflow-x-auto/);
    expect(shell).toContain("ADMIN_NAV");
    expect(shell).toContain("useCommandPaletteHotkey");
    expect(shell).toContain("data-admin-breadcrumb");
    // Mission 2: the console uses the player-area Brand itself (words never wrap there);
    // the role is a separate chip
    expect(shell).toContain('<Brand to="/admin"');
    expect(read("src/components/layout/Brand.tsx")).toContain("whitespace-nowrap");
    expect(shell).toContain("data-admin-role");
  });
});

describe("VGL Admin 1.0 — evidence-only health", () => {
  it("never reports ok with an unknown or missing source", () => {
    expect(worstHealth(["ok", "ok", "ok"])).toBe("ok");
    expect(worstHealth(["ok", "unknown"])).toBe("unknown");
    expect(worstHealth([])).toBe("unknown");
    expect(worstHealth(["ok", "warn", "unknown"])).toBe("warn");
    expect(worstHealth(["fail", "ok"])).toBe("fail");
  });

  it("renders state as text, not colour alone", () => {
    const html = renderToString(
      <I18nProvider initialLocale="pt-BR">
        <HealthPill health="unknown" label="Sem evidência" />
        <KpiTile label="Total" value={4} />
      </I18nProvider>,
    );
    expect(html).toContain("Sem evidência");
    expect(html).toContain('data-health="unknown"');
    expect(html).toContain("data-admin-stat");
    expect(html).toMatch(/>4</);
  });

  it("the Command Center reads only existing server functions (no new query, no write)", () => {
    const src = read("src/routes/_authenticated/admin/index.tsx");
    for (const fn of [
      "getAdminOverview",
      "getAdminPipelineOverview",
      "getAdminParserWorkerStatus",
      "getSupportEmailStatus",
      "listAuditLogs",
    ])
      expect(src).toContain(fn);
    expect(src).not.toMatch(/useMutation|adminRetryDemoJob|adminCleanupDemos|sendSupportEmailTest/);
    expect(src).not.toMatch(/supabase/);
  });
});

describe("VGL Admin 1.0 — user management", () => {
  it("URL state accepts only known values", () => {
    expect(
      validateUsersSearch({
        q: "  ana ",
        role: "admin_master",
        status: "inactive",
        since: "30",
        sort: "last_login_at",
        dir: "asc",
        page: "3",
        size: "50",
      }),
    ).toEqual({
      q: "  ana ",
      role: "admin_master",
      status: "inactive",
      since: 30,
      sort: "last_login_at",
      dir: "asc",
      page: 3,
      size: 50,
    });
    expect(
      validateUsersSearch({
        role: "root",
        status: "x",
        since: 5,
        sort: "password",
        size: 999,
        page: -1,
      }),
    ).toEqual({});
  });

  it("server sorting is whitelisted and the default stays newest sign-ups first", () => {
    const src = read("src/lib/admin.functions.ts");
    expect(src).toContain(
      'export const ADMIN_USER_SORTS = ["created_at", "last_login_at", "display_name", "email"] as const;',
    );
    expect(src).toMatch(
      /ADMIN_USER_SORTS\.includes\(data\.sort as AdminUserSort\)\s*\?\s*\(data\.sort as AdminUserSort\)\s*:\s*"created_at"/,
    );
    expect(src).toContain("await resolveAdmin(context as Ctx);");
  });

  it("bulk changes keep their confirmation and players-only rule; the detail page reuses the same actions", () => {
    const users = read("src/routes/_authenticated/admin/users.tsx");
    expect(users).toContain("setBulkConfirm(");
    expect(users).toContain('disabled={user.role !== "player"}');
    expect(users).toContain("bulkSetAdminUserStatus");
    const page = read("src/routes/_authenticated/admin/users_.$userId.tsx");
    expect(page).toContain('variant="page"');
    const detail = read("src/components/admin/UserDetailDialog.tsx");
    expect(detail).toContain("<AlertDialog");
    expect(detail).toContain("setAdminUserStatus");
  });
});

describe("VGL Admin 1.0 — keys in 5 languages", () => {
  it("every adminx.* key exists in every locale", () => {
    const keys = Object.keys(dictionaries["pt-BR"]).filter((k) => k.startsWith("adminx."));
    expect(keys.length).toBeGreaterThan(80);
    for (const l of LOCALES)
      for (const k of keys)
        expect((dictionaries[l] as Record<string, string>)[k], `${l}:${k}`).toBeTruthy();
  });
});
