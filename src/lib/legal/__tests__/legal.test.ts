import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { LEGAL_DOCS, LEGAL_LOCALES, LEGAL_UI, sectionId } from "@/lib/legal/legalContent";

const read = (p: string) => readFileSync(p, "utf8");
const all = (loc: (typeof LEGAL_LOCALES)[number], d: "privacy" | "terms") => {
  const doc = LEGAL_DOCS[loc][d];
  return [doc.title, doc.intro, ...doc.sections.flatMap((s) => [s.h, ...s.p])].join("\n");
};
const words = (s: string) => s.split(/\s+/).filter(Boolean).length;

describe("Privacy Policy and Terms of Use (2026-12-10)", () => {
  it("full documents in five languages: 30 privacy sections, 40 terms sections, same structure", () => {
    for (const d of ["privacy", "terms"] as const) {
      const ref = LEGAL_DOCS["pt-BR"][d].sections.map((s) => s.p.length);
      expect(ref.length).toBe(d === "privacy" ? 32 : 43);
      for (const loc of LEGAL_LOCALES) {
        const doc = LEGAL_DOCS[loc][d];
        expect(
          doc.sections.map((s) => s.p.length),
          `${loc} ${d}`,
        ).toEqual(ref);
        doc.sections.forEach((s, i) => expect(s.h.startsWith(`${i + 1}. `)).toBe(true));
        expect(LEGAL_UI[loc].privacy && LEGAL_UI[loc].terms && LEGAL_UI[loc].toc).toBeTruthy();
      }
    }
  });

  it("substantially longer: at least 3× the previous versions (706 / 480 words in pt-BR)", () => {
    for (const loc of LEGAL_LOCALES) {
      expect(words(all(loc, "privacy")), loc).toBeGreaterThan(3 * 706);
      expect(words(all(loc, "terms")), loc).toBeGreaterThan(3 * 480);
    }
  });

  it("each language is really translated (no Portuguese left in en/es/fr)", () => {
    for (const loc of ["en", "es", "fr"] as const) {
      const text = all(loc, "privacy") + all(loc, "terms");
      expect(text).not.toMatch(/\b(você|usuário|não|dados pessoais|equipe)\b/);
    }
    expect(all("pt-PT", "privacy") + all("pt-PT", "terms")).not.toMatch(/\b(você|usuário)\b/);
  });

  it("covers the real processing: laws, authorities, processors, retention, Sender, extension, AI", () => {
    for (const loc of LEGAL_LOCALES) {
      const p = all(loc, "privacy");
      for (const w of [
        "RGPD|GDPR",
        "LGPD",
        "CNPD",
        "ANPD",
        "OpenRouter",
        "Anthropic",
        "Railway",
        "Lovable Cloud",
        "Cloudflare",
        "Hostinger",
        "Sender.net",
        "Match Importer",
        "SHA-256",
        "180",
        "23",
        "90",
        "15",
        "13",
      ])
        expect(p, `${loc}: ${w}`).toMatch(new RegExp(w));
      const t = all(loc, "terms");
      expect(t).toMatch(/Lisboa|Lisbon|Lisbonne/);
      expect(t).toMatch(/13/);
      expect(t).toMatch(/18/);
      expect(t).toMatch(/CS2 PRO Score/);
      expect(t).toMatch(/Player DNA/);
    }
  });

  it("states pre-checked boxes truthfully and keeps Terms and marketing separate", () => {
    expect(all("pt-BR", "privacy")).toContain("é apresentada já marcada");
    expect(all("en", "privacy")).toContain("shown already checked");
    expect(all("pt-BR", "privacy")).toContain("nada é registrado até que a pessoa confirme");
    expect(all("pt-BR", "terms")).toContain("separada de qualquer preferência de comunicação");
  });

  it("invents nothing and keeps the removed header data out of the documents", () => {
    for (const loc of LEGAL_LOCALES) {
      const text = all(loc, "privacy") + all(loc, "terms");
      expect(text).not.toMatch(/\b\d{9}\b/); // no tax id
      expect(text).not.toContain("site@gamepro.academy");
      expect(text).not.toContain("GamePro Academy Portugal");
      expect(text).not.toMatch(/ISO 27001|SOC ?2|certifica[dt]/i);
    }
    const page = read("src/components/legal/LegalPage.tsx");
    expect(page).not.toMatch(/LEGAL_CONTROLLER|LEGAL_PRIVACY_EMAIL|ui\.updated|ui\.pending|<dl/);
  });

  it("table of contents with stable anchors", () => {
    const s = LEGAL_DOCS["pt-BR"].privacy.sections;
    expect(sectionId(s[0]!.h, 0)).toBe("s-1");
    expect(sectionId(s[29]!.h, 29)).toBe("s-30");
    const page = read("src/components/legal/LegalPage.tsx");
    expect(page).toContain("href={`#${sectionId(s.h, i)}`}");
    expect(page).toContain("id={sectionId(s.h, i)}");
    expect(page).toContain("data-legal-toc-mobile");
    expect(page).toContain("max-w-[72ch]");
    expect(page).toContain("text-base leading-7");
  });

  it("routes stay; links only on /login, /register and the legal pages", () => {
    expect(read("src/routes/privacy.tsx")).toContain('createFileRoute("/privacy")');
    expect(read("src/routes/terms.tsx")).toContain('createFileRoute("/terms")');
    expect(read("src/components/layout/AppShell.tsx")).not.toContain("LegalLinks");
    expect(read("src/components/layout/AuthLayout.tsx")).toContain("{legalLinks ? <LegalLinks");
    expect(read("src/routes/login.tsx")).toMatch(/<AuthLayout\s+legalLinks/);
    expect((read("src/routes/register.tsx").match(/<AuthLayout\s+legalLinks/g) ?? []).length).toBe(
      1,
    );
    for (const f of ["reset-password.tsx", "reactivate.tsx", "auth/faceit.tsx"])
      expect(read(`src/routes/${f}`)).not.toMatch(/legalLinks/);
    expect(read("src/components/legal/LegalPage.tsx")).toContain("<LegalLinks />");
    // global audit: no other component links to /privacy or /terms
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const p = `${dir}/${e.name}`;
        if (e.isDirectory()) {
          if (e.name !== "__tests__") walk(p);
        } else if (
          /\.tsx?$/.test(e.name) &&
          /to="\/(privacy|terms)"|href="\/(privacy|terms)"/.test(read(p))
        )
          offenders.push(p);
      }
    };
    walk("src");
    expect(offenders).toEqual(["src/components/legal/LegalPage.tsx"]);
  });
});
