import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  LEGAL_CONTROLLER,
  LEGAL_DOCS,
  LEGAL_LOCALES,
  LEGAL_PRIVACY_EMAIL,
  LEGAL_UI,
} from "@/lib/legal/legalContent";

const all = (loc: (typeof LEGAL_LOCALES)[number], d: "privacy" | "terms") => {
  const doc = LEGAL_DOCS[loc][d];
  return [doc.title, doc.intro, ...doc.sections.flatMap((s) => [s.h, ...s.p])].join("\n");
};

describe("Missão 3 · F8 — Privacy Policy and Terms of Use", () => {
  it("five languages with the same structure", () => {
    for (const d of ["privacy", "terms"] as const) {
      const ref = LEGAL_DOCS["pt-BR"][d].sections.map((s) => s.p.length);
      for (const loc of LEGAL_LOCALES) {
        expect(LEGAL_DOCS[loc][d].sections.map((s) => s.p.length)).toEqual(ref);
        expect(LEGAL_UI[loc].privacy && LEGAL_UI[loc].terms).toBeTruthy();
      }
    }
  });
  it("states the controller, contact, laws, authorities and processors in every language", () => {
    for (const loc of LEGAL_LOCALES) {
      const p = all(loc, "privacy");
      expect(p).toContain(LEGAL_CONTROLLER);
      expect(p).toContain(LEGAL_PRIVACY_EMAIL);
      for (const w of [
        "RGPD|GDPR",
        "LGPD",
        "CNPD",
        "ANPD",
        "OpenRouter",
        "Railway",
        "Lovable Cloud",
        "Hostinger",
        "13",
      ])
        expect(p).toMatch(new RegExp(w));
      expect(p).toMatch(/30/); // dissolved team retention
      const t = all(loc, "terms");
      expect(t).toMatch(/Lisboa|Lisbon|Lisbonne/);
      expect(t).toMatch(/13/);
      expect(t).toMatch(/18/);
    }
  });
  it("invents no company registration data (NIF/address shown as pending)", () => {
    for (const loc of LEGAL_LOCALES) {
      expect(all(loc, "privacy") + all(loc, "terms")).not.toMatch(/\b\d{9}\b/);
      expect(LEGAL_UI[loc].pending).toMatch(/NIF/);
    }
  });
  it("marketing consent is described as opt-in and revocable", () => {
    expect(all("pt-BR", "privacy")).toMatch(/nunca vem pré-marcado/);
    expect(all("en", "privacy")).toMatch(/never pre-ticked/);
  });
  it("public routes and footer links on login/register and in the app", () => {
    expect(readFileSync("src/routes/privacy.tsx", "utf8")).toContain('createFileRoute("/privacy")');
    expect(readFileSync("src/routes/terms.tsx", "utf8")).toContain('createFileRoute("/terms")');
    expect(readFileSync("src/components/layout/AuthLayout.tsx", "utf8")).toContain("<LegalLinks");
    expect(readFileSync("src/components/layout/AppShell.tsx", "utf8")).toContain("<LegalLinks");
    expect(readFileSync("src/components/legal/LegalPage.tsx", "utf8")).toContain(
      "<LanguageSelector",
    );
  });
});
