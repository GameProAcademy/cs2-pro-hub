/**
 * 2026-12-10 — wording of the "changes to this policy / these Terms" clauses (owner text).
 * The policy and the Terms no longer promise an individual or advance notice of every change;
 * the current version is published on the page and the reader is advised to check it regularly.
 */
import { describe, expect, it } from "vitest";

import { LEGAL_DOCS, LEGAL_LOCALES } from "@/lib/legal/legalContent";

const PRIVACY_PT_BR =
  "Esta Política poderá ser atualizada periodicamente para refletir mudanças nos serviços, nas práticas de tratamento de dados ou na legislação aplicável. A versão vigente estará disponível nesta página. Recomendamos sua consulta regular para acompanhar eventuais alterações.";
const TERMS_PT_BR =
  "Estes Termos poderão ser atualizados periodicamente para refletir mudanças no serviço ou na legislação aplicável. A versão vigente será publicada nesta página, e recomendamos sua consulta regular. Caso não concorde com as condições atualizadas, você poderá deixar de utilizar o serviço e solicitar a exclusão da sua conta.";

const OLD = [
  /Alterações relevantes serão comunicadas/,
  /Relevant changes will be announced/,
  /Los cambios relevantes se comunicarán/,
  /changements importants seront annoncés/,
  /antes de entrarem em vigor/,
  /before they take effect/,
];

const clause = (loc: (typeof LEGAL_LOCALES)[number], doc: "privacy" | "terms") => {
  const sections = LEGAL_DOCS[loc][doc].sections;
  return sections[doc === "privacy" ? 28 : 36]!.p.join(" ");
};

describe("legal update wording", () => {
  it("pt-BR uses the approved text verbatim", () => {
    expect(clause("pt-BR", "privacy")).toBe(PRIVACY_PT_BR);
    expect(clause("pt-BR", "terms")).toBe(TERMS_PT_BR);
  });

  it("the old promise of advance notice is gone in all five languages, everywhere in both documents", () => {
    for (const loc of LEGAL_LOCALES)
      for (const doc of ["privacy", "terms"] as const) {
        const d = LEGAL_DOCS[loc][doc];
        const text = [d.intro, ...d.sections.flatMap((s) => [s.h, ...s.p])].join("\n");
        for (const old of OLD) expect(text, `${loc} ${doc}`).not.toMatch(old);
      }
  });

  it("every language says the current version is on the page; the Terms keep the right to leave and delete the account", () => {
    const page = /nesta página|this page|esta página|cette page/;
    const leave = /exclusão|eliminação|deletion|eliminación|suppression/;
    for (const loc of LEGAL_LOCALES) {
      expect(clause(loc, "privacy"), loc).toMatch(page);
      expect(clause(loc, "terms"), loc).toMatch(page);
      expect(clause(loc, "terms"), loc).toMatch(leave);
    }
  });

  it("the clauses stay in their sections (29 privacy, 37 terms)", () => {
    for (const loc of LEGAL_LOCALES) {
      expect(LEGAL_DOCS[loc].privacy.sections[28]!.h.startsWith("29. ")).toBe(true);
      expect(LEGAL_DOCS[loc].terms.sections[36]!.h.startsWith("37. ")).toBe(true);
    }
  });
});
