/**
 * VGL Admin 1.0 — production smoke of the administration (2026-12-03). Read-only.
 *
 * Runs only with E2E_ADMIN_SMOKE=1 (its own manual workflow).
 *  1. Gate: the PM2 player account (E2E_A_*) opening any /admin route lands on /dashboard and never
 *     sees the admin shell (authorisation is server-side; this checks the outcome).
 *  2. Admin: with E2E_ADMIN_EMAIL / E2E_ADMIN_PASSWORD (optional secrets) every admin route at
 *     seven widths: shell + breadcrumb render, no horizontal overflow, no text under 12 px, no
 *     uncaught page error; the Command Center reaches a status, the users list has rows, the
 *     command palette opens, one user profile page opens. Without those secrets this part is
 *     reported as MANUAL_REQUIRED (skipped), never as passed.
 * Nothing is clicked that writes: no create, edit, status, reset, bulk, retry, cleanup or e-mail test.
 * Credentials are never printed. The summary holds counts only.
 */
import { writeFileSync } from "node:fs";

import { type Page, expect, test } from "@playwright/test";

const player = { email: process.env["E2E_A_EMAIL"], password: process.env["E2E_A_PASSWORD"] };
const admin = {
  email: process.env["E2E_ADMIN_EMAIL"],
  password: process.env["E2E_ADMIN_PASSWORD"],
};
test.describe.configure({ mode: "serial" });
test.skip(process.env["E2E_ADMIN_SMOKE"] !== "1", "Admin smoke runs only from its own workflow");
test.setTimeout(15 * 60_000);

const WIDTHS = [360, 390, 430, 768, 1024, 1280, 1440] as const;
const ROUTES = [
  "/admin",
  "/admin/notifications",
  "/admin/users",
  "/admin/pipeline",
  "/admin/demo-e2e",
  "/admin/r5-forensic",
  "/admin/steam-history-probe",
  "/admin/catalog",
  "/admin/support",
  "/admin/audit",
] as const;
const summary: Record<string, unknown> = { startedAt: new Date().toISOString() };

async function login(
  page: Page,
  who: { email?: string | undefined; password?: string | undefined },
) {
  await page.goto("/login");
  const form = page.locator('form[data-hydrated="true"]');
  await form.waitFor({ state: "visible", timeout: 60_000 });
  await form.locator('input[type="email"]').fill(who.email ?? "");
  await form.locator('input[type="password"]').fill(who.password ?? "");
  await form.locator('button[type="submit"]').click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 60_000 });
  // VGLX: where the sign-in landed (role-based: Master Admin → /admin, player → /dashboard).
  return new URL(page.url()).pathname;
}

async function audit(page: Page) {
  return page.evaluate(() => {
    const doc = document.documentElement;
    let small = 0;
    for (const el of Array.from(document.querySelectorAll<HTMLElement>("main *"))) {
      if (!el.childNodes.length || el.offsetParent === null) continue;
      const own = Array.from(el.childNodes).some(
        (n) => n.nodeType === 3 && (n.textContent ?? "").trim() !== "",
      );
      if (own && parseFloat(getComputedStyle(el).fontSize) < 12) small += 1;
    }
    return { overflow: doc.scrollWidth - doc.clientWidth, smallText: small };
  });
}

function writeSummary() {
  summary["finishedAt"] = new Date().toISOString();
  console.log(`[admin-smoke] ${JSON.stringify(summary)}`);
  const out = process.env["E2E_SUMMARY_PATH"];
  if (out) writeFileSync(out, JSON.stringify(summary, null, 2));
}

test("gate — a player never reaches the administration", async ({ page }) => {
  test.skip(!player.email || !player.password, "MANUAL_REQUIRED: E2E_A_EMAIL / E2E_A_PASSWORD");
  const landed = await login(page, player);
  summary["playerLanding"] = landed;
  expect(landed, "player lands on the dashboard").toBe("/dashboard");
  const gate: Record<string, string> = {};
  for (const path of ["/admin", "/admin/users", "/admin/pipeline", "/admin/support"]) {
    await page.goto(path);
    await page.waitForURL((u) => !u.pathname.startsWith("/admin"), { timeout: 30_000 });
    expect(await page.locator("[data-admin-shell]").count(), path).toBe(0);
    gate[path] = new URL(page.url()).pathname;
  }
  summary["playerGate"] = gate;
  writeSummary();
});

test("admin — every admin screen, seven widths, read-only", async ({ page }) => {
  if (!admin.email || !admin.password) {
    summary["admin"] = "MANUAL_REQUIRED: E2E_ADMIN_EMAIL / E2E_ADMIN_PASSWORD not configured";
    writeSummary();
    test.skip(true, "MANUAL_REQUIRED: E2E_ADMIN_EMAIL / E2E_ADMIN_PASSWORD");
    return;
  }
  const pageErrors: string[] = [];
  page.on("pageerror", (e) => pageErrors.push(e.message.slice(0, 120)));
  const landed = await login(page, admin);
  summary["adminLanding"] = landed;
  expect(landed, "Master Admin lands on the Command Center").toBe("/admin");

  const routes: Record<string, Record<number, { overflow: number; smallText: number }>> = {};
  const failures: string[] = [];
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    for (const path of ROUTES) {
      await page.goto(path);
      await page.waitForLoadState("networkidle", { timeout: 30_000 }).catch(() => undefined);
      await expect(page.locator("[data-admin-shell]"), path).toBeVisible();
      await expect(page.locator("main h1").first(), path).toBeVisible();
      if (width >= 640) await expect(page.locator("[data-admin-breadcrumb]"), path).toBeVisible();
      const a = await audit(page);
      (routes[path] ??= {})[width] = a;
      if (a.overflow > 0 || a.smallText > 0)
        failures.push(`${path}@${width}:o${a.overflow}/s${a.smallText}`);
    }
  }
  summary["routes"] = routes;
  summary["layoutFailures"] = failures;

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/admin");
  await expect(page.locator("[data-cc-status]:not([data-cc-status='unknown'])")).toBeVisible({
    timeout: 60_000,
  });
  summary["commandCenter"] = {
    status: await page.locator("[data-cc-status]").getAttribute("data-cc-status"),
    services: await page.locator("[data-cc-health]").count(),
    kpis: await page.locator("[data-admin-stat]").count(),
    navItems: await page.locator("[data-admin-sidebar] [data-admin-nav]").count(),
  };
  await page.keyboard.press("Control+k");
  await expect(page.locator("[data-admin-palette]")).toBeVisible();
  await page.keyboard.press("Escape");

  await page.goto("/admin/users?sort=last_login_at");
  await expect(page.locator("table [data-user-row]").first()).toBeVisible();
  const rows = await page.locator("table [data-user-row]").count();
  await page.locator("table [data-user-row] a").first().click();
  await expect(page.locator("[data-user-detail-page]")).toBeVisible({ timeout: 60_000 });
  // The tab bar renders after the detail query resolves: wait for it before counting.
  await expect(page.locator("[data-user-tabs] [role='tab']").first()).toBeVisible({
    timeout: 60_000,
  });
  summary["users"] = {
    rows,
    profileTabs: await page.locator("[data-user-tabs] [role='tab']").count(),
  };

  summary["pageErrors"] = pageErrors;
  writeSummary();
  expect(failures, "layout failures").toEqual([]);
  expect(pageErrors, "page errors").toEqual([]);
});
