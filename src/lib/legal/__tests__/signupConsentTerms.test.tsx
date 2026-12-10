// @vitest-environment happy-dom
/**
 * Sign-up: two independent boxes (news e-mail / Terms), both pre-checked by the owner's decision;
 * Terms acceptance recorded separately with version + time; profile consent card for players who
 * never decided (shown on, nothing recorded until confirmed).
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

import { I18nProvider } from "@/i18n";
import { dictionaries, type Locale } from "@/i18n/config";
import { TERMS_VERSION } from "@/lib/legal/legalContent";
import { MARKETING_CONSENT_VERSION } from "@/lib/marketing/provider";

const getMine = vi.fn();
const setMine = vi.fn();
vi.mock("@/lib/marketing/marketing.functions", () => ({
  getMyMarketingConsent: () => getMine(),
  setMyMarketingConsent: (a: { data: { granted: boolean } }) => setMine(a.data.granted),
}));
const { MarketingConsentCard } = await import("@/components/profile/MarketingConsentCard");

const read = (p: string) => readFileSync(p, "utf8");
const LOCALES: Locale[] = ["pt-BR", "pt-PT", "en", "es", "fr"];
const tr = (l: Locale, k: string) => (dictionaries[l] as Record<string, string>)[k];
const REG = read("src/routes/register.tsx");
const MIG = read("supabase/migrations/20261210100000_terms_acceptance.sql");

let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  getMine.mockReset();
  setMine.mockReset();
});
async function mount(node: ReactNode) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    root = createRoot(host);
    root.render(
      <QueryClientProvider client={qc}>
        <I18nProvider initialLocale="pt-BR">{node}</I18nProvider>
      </QueryClientProvider>,
    );
  });
  await act(async () => new Promise((r) => setTimeout(r, 20)));
}
const $ = (s: string) => document.querySelector<HTMLElement>(s);

describe("/register — two independent boxes", () => {
  it("both start checked", () => {
    expect(REG).toContain("const [marketingOptIn, setMarketingOptIn] = useState(true);");
    expect(REG).toContain("const [termsAccepted, setTermsAccepted] = useState(true);");
  });

  it("exact texts, separate and accessible", () => {
    expect(tr("pt-BR", "m3.marketing.signupShort")).toBe("Receber as novidades por e-mail.");
    expect(tr("pt-BR", "m3.legal.termsAgree")).toBe("Concordo com os Termos de Uso");
    expect(REG).toContain("data-marketing-consent");
    expect(REG).toContain("data-terms-consent");
    expect(REG).toContain('aria-describedby="signup-marketing-text"');
    expect(REG).toContain('aria-describedby="signup-terms-text"');
    expect(REG).toContain('aria-required="true"');
    // a visual separator between the two choices
    expect(REG.indexOf("data-marketing-consent")).toBeLessThan(REG.indexOf("aria-hidden />"));
    expect(REG.indexOf("aria-hidden />")).toBeLessThan(REG.indexOf("data-terms-consent"));
  });

  it("marketing can be unchecked and is never a condition; Terms are required", () => {
    expect(REG).toContain("onChange={(e) => setMarketingOptIn(e.target.checked)}");
    expect(REG).toContain(
      'if (!termsAccepted) return setError(t("m3.legal.termsRequired" as TranslationKey));',
    );
    expect(REG).not.toMatch(/if \(!marketingOptIn\)/);
    const pre = read("src/lib/account/accountLifecycle.functions.ts");
    expect(pre).toContain("if (data.termsAccepted === false) return { ok: false };");
  });

  it("each decision travels on its own key with its own version", () => {
    expect(REG).toMatch(
      /\.\.\.\(marketingOptIn\s*\?\s*\{ marketing_opt_in: "true", marketing_consent_version: MARKETING_CONSENT_VERSION \}/,
    );
    expect(REG).toContain('terms_accepted: "true"');
    expect(REG).toContain("terms_version: TERMS_VERSION");
    expect(REG).toContain('terms_default_checked: "true"');
    expect(TERMS_VERSION).toMatch(/^terms-\d{4}-\d{2}-\d{2}$/);
    expect(MARKETING_CONSENT_VERSION).toBe("marketing-v2-2026-12-10");
    expect(MARKETING_CONSENT_VERSION).toMatch(/^marketing-v[0-9]+-[0-9]{4}-[0-9]{2}-[0-9]{2}$/);
  });

  it("Terms acceptance is its own audited table (version + timestamp), never mixed with marketing", () => {
    expect(MIG).toContain("CREATE TABLE IF NOT EXISTS public.terms_acceptances");
    expect(MIG).toContain("accepted_at timestamptz NOT NULL DEFAULT now()");
    expect(MIG).toContain("terms_version text NOT NULL CHECK (terms_version ~ '^terms-");
    expect(MIG).toContain("UNIQUE (user_id, terms_version)");
    const code = MIG.replace(/--.*$/gm, "");
    expect(code).not.toMatch(/marketing_consents|marketing_opt_in/);
    expect(MIG).toContain("USING (user_id = auth.uid())");
    expect(MIG).toContain(
      "REVOKE ALL ON public.terms_acceptances FROM PUBLIC, anon, authenticated;",
    );
    // recording never blocks sign-up and nothing is inferred for older users
    expect(MIG).toContain("EXCEPTION WHEN OTHERS THEN\n  RETURN NEW;");
    expect(MIG).not.toMatch(
      /INSERT INTO public\.terms_acceptances[\s\S]*SELECT[\s\S]*FROM auth\.users/,
    );
  });

  it("texts in all 5 locales", () => {
    for (const l of LOCALES)
      for (const k of [
        "m3.marketing.signupShort",
        "m3.legal.termsAgree",
        "m3.legal.termsRequired",
        "m3.marketing.consent",
        "m3.marketing.pending",
        "m3.marketing.confirm",
      ])
        expect(tr(l, k), `${l} ${k}`).toBeTruthy();
  });
});

describe("/profile — Novidades por e-mail", () => {
  it("exact new text", () => {
    expect(tr("pt-BR", "m3.marketing.consent")).toBe(
      "Quero receber por e-mail novidades, dicas de treino e informações do CS2 PRO.",
    );
  });

  it("never decided: shown on, but nothing is recorded until the player confirms", async () => {
    getMine.mockResolvedValue({ granted: false, version: null, grantedAt: null, revokedAt: null });
    setMine.mockResolvedValue({
      granted: true,
      version: MARKETING_CONSENT_VERSION,
      grantedAt: "2026-12-10T12:00:00Z",
      revokedAt: null,
    });
    await mount(<MarketingConsentCard />);
    expect($('[role="switch"]')?.getAttribute("aria-checked")).toBe("true");
    expect($("[data-marketing-undecided]")).not.toBeNull();
    expect(setMine).not.toHaveBeenCalled();
    await act(async () => {
      $("[data-marketing-confirm]")!.click();
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(setMine).toHaveBeenCalledWith(true);
    expect($("[data-marketing-undecided]")).toBeNull();
  });

  it("never decided and turned off: records an explicit revoke", async () => {
    getMine.mockResolvedValue({ granted: false, version: null, grantedAt: null, revokedAt: null });
    setMine.mockResolvedValue({
      granted: false,
      version: MARKETING_CONSENT_VERSION,
      grantedAt: null,
      revokedAt: "2026-12-10T12:00:00Z",
    });
    await mount(<MarketingConsentCard />);
    await act(async () => {
      $('[role="switch"]')!.click();
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(setMine).toHaveBeenCalledWith(false);
  });

  it("recorded decisions are preserved as they are (revoked stays off, with date)", async () => {
    getMine.mockResolvedValue({
      granted: false,
      version: "marketing-v1-2026-12-09",
      grantedAt: "2026-12-09T18:01:34Z",
      revokedAt: "2026-12-09T18:01:37Z",
    });
    await mount(<MarketingConsentCard />);
    expect($('[role="switch"]')?.getAttribute("aria-checked")).toBe("false");
    expect($("[data-marketing-undecided]")).toBeNull();
    expect(document.body.textContent).toContain("Desativado em");
  });
});
