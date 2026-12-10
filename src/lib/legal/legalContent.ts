/**
 * Privacy Policy and Terms of Use, in the five languages of the app (version 2026-12-10).
 *
 * The texts describe what the platform actually does (auth/identity functions, demo pipeline,
 * AI Coach provider, team retention, account lifecycle, e-mail transport, Sender.net, Match
 * Importer). The full documents live in ./docs (one file per language and document).
 *
 * Owner's decision (2026-12-10): the page header shows no update date, controller or privacy
 * contact, and that information is not moved elsewhere in the documents. Company registration
 * data (NIF, registered address) is still never invented.
 */
import { privacyEn } from "./docs/privacy.en";
import { privacyEs } from "./docs/privacy.es";
import { privacyFr } from "./docs/privacy.fr";
import { privacyPtBR } from "./docs/privacy.pt-BR";
import { privacyPtPT } from "./docs/privacy.pt-PT";
import { termsEn } from "./docs/terms.en";
import { termsEs } from "./docs/terms.es";
import { termsFr } from "./docs/terms.fr";
import { termsPtBR } from "./docs/terms.pt-BR";
import { termsPtPT } from "./docs/terms.pt-PT";
import type { LegalDoc } from "./legalTypes";

export type { LegalDoc, LegalSection } from "./legalTypes";

export const LEGAL_LOCALES = ["pt-BR", "pt-PT", "en", "es", "fr"] as const;
export type LegalLocale = (typeof LEGAL_LOCALES)[number];
export type LegalDocId = "privacy" | "terms";

/** Version of both documents. */
export const LEGAL_VERSION = "2026-12-10";
/** Version recorded in terms_acceptances when the sign-up "Concordo com os Termos de Uso" is on. */
export const TERMS_VERSION = `terms-${LEGAL_VERSION}`;

type Ui = {
  language: string;
  privacy: string;
  terms: string;
  back: string;
  toc: string;
  top: string;
};

export const LEGAL_UI: Record<LegalLocale, Ui> = {
  "pt-BR": {
    language: "Idioma",
    privacy: "Política de Privacidade",
    terms: "Termos de Uso",
    back: "Voltar ao início",
    toc: "Nesta página",
    top: "Voltar ao topo",
  },
  "pt-PT": {
    language: "Idioma",
    privacy: "Política de Privacidade",
    terms: "Termos de Utilização",
    back: "Voltar ao início",
    toc: "Nesta página",
    top: "Voltar ao topo",
  },
  en: {
    language: "Language",
    privacy: "Privacy Policy",
    terms: "Terms of Use",
    back: "Back to home",
    toc: "On this page",
    top: "Back to top",
  },
  es: {
    language: "Idioma",
    privacy: "Política de Privacidad",
    terms: "Términos de Uso",
    back: "Volver al inicio",
    toc: "En esta página",
    top: "Volver arriba",
  },
  fr: {
    language: "Langue",
    privacy: "Politique de confidentialité",
    terms: "Conditions d'utilisation",
    back: "Retour à l'accueil",
    toc: "Sur cette page",
    top: "Retour en haut",
  },
};

export const LEGAL_DOCS: Record<LegalLocale, Record<LegalDocId, LegalDoc>> = {
  "pt-BR": { privacy: privacyPtBR, terms: termsPtBR },
  "pt-PT": { privacy: privacyPtPT, terms: termsPtPT },
  en: { privacy: privacyEn, terms: termsEn },
  es: { privacy: privacyEs, terms: termsEs },
  fr: { privacy: privacyFr, terms: termsFr },
};

export function isLegalLocale(v: unknown): v is LegalLocale {
  return typeof v === "string" && (LEGAL_LOCALES as readonly string[]).includes(v);
}

/** Stable anchor of a section: its number ("1. Intro…" → "s-1"). */
export function sectionId(heading: string, index: number): string {
  const n = /^(\d+)\./.exec(heading)?.[1];
  return `s-${n ?? index + 1}`;
}
