/**
 * Since 2026-12-19 the GamePro ID is the only way into CS2 INSIGHTS: the site has no local
 * e-mail/password form. The smoke runs get the test account's session straight from Supabase Auth
 * and store it where supabase-js keeps it (localStorage `sb-<ref>-auth-token`); everything after
 * that is the real app. Credentials only travel in the token request body, never in a URL.
 */
import { expect, type Page } from "@playwright/test";

const supabaseUrl = process.env["E2E_SUPABASE_URL"] ?? "https://wnrqnkvuclvtfdkuuabs.supabase.co";
// Public client key (it ships in the site bundle; not a secret).
const supabaseKey =
  process.env["E2E_SUPABASE_PUBLISHABLE_KEY"] ?? "sb_publishable_ob_bwShxaJhzD4NGTA9q5g_WjPs7QLq";

export async function sessionSignIn(
  page: Page,
  who: { email?: string | undefined; password?: string | undefined },
  to = "/login",
): Promise<string> {
  const res = await page.request.post(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
    headers: { apikey: supabaseKey, "content-type": "application/json" },
    data: { email: who.email ?? "", password: who.password ?? "" },
  });
  expect(res.ok(), "test account session").toBeTruthy();
  const session = (await res.json()) as Record<string, unknown>;
  const ref = new URL(supabaseUrl).hostname.split(".")[0] ?? "";
  await page.goto("/privacy");
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), [
    `sb-${ref}-auth-token`,
    JSON.stringify(session),
  ] as const);
  // /login resumes a valid session and sends it where a real sign-in lands (role-based).
  await page.goto(to);
  await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 60_000 });
  return new URL(page.url()).pathname;
}

/** The app's sign-out ends the session here and goes to the GamePro ID logout (not followed). */
export async function signOutToGameProId(page: Page, click: () => Promise<void>): Promise<void> {
  await page.route("https://id.gamepro.gg/**", (route) =>
    route.fulfill({ status: 200, contentType: "text/plain", body: "ok" }),
  );
  await click();
  await page.waitForURL(/^https:\/\/id\.gamepro\.gg\/oauth\/logout\?client_id=cs2pro/);
  await page.unroute("https://id.gamepro.gg/**");
}
