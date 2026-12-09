/**
 * Missão 3 (Frente 8) — public legal page (Privacy Policy / Terms of Use) in the viewer's
 * language, with the app's own language selector. Content: src/lib/legal/legalContent.ts.
 */
import { Link } from "@tanstack/react-router";

import { LanguageSelector } from "@/components/common/LanguageSelector";
import { Brand } from "@/components/layout/Brand";
import { useI18n } from "@/i18n";
import {
  isLegalLocale,
  LEGAL_CONTROLLER,
  LEGAL_DOCS,
  LEGAL_PRIVACY_EMAIL,
  LEGAL_UI,
  LEGAL_VERSION,
  type LegalDocId,
} from "@/lib/legal/legalContent";

export function LegalPage({ doc }: { doc: LegalDocId }) {
  const { locale, intlTag } = useI18n();
  const loc = isLegalLocale(locale) ? locale : "en";
  const ui = LEGAL_UI[loc];
  const content = LEGAL_DOCS[loc][doc];
  const updated = new Intl.DateTimeFormat(intlTag, { dateStyle: "long", timeZone: "UTC" }).format(
    new Date(`${LEGAL_VERSION}T00:00:00Z`),
  );
  return (
    <div className="min-h-screen bg-background" data-legal-page={doc}>
      <header className="border-b border-border bg-card/60 backdrop-blur">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-5 py-4">
          <Link to="/login" aria-label={ui.back}>
            <Brand />
          </Link>
          <div className="flex items-center gap-2">
            <span className="sr-only">{ui.language}</span>
            <LanguageSelector compact />
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-3xl space-y-8 px-5 py-10" lang={loc}>
        <div className="space-y-3">
          <p className="font-mono text-xs uppercase tracking-[0.2em] text-primary">CS2 PRO</p>
          <h1 className="font-display text-3xl font-bold uppercase tracking-tight text-foreground">
            {content.title}
          </h1>
          <dl className="grid gap-1 text-sm text-muted-foreground sm:grid-cols-[auto_1fr] sm:gap-x-4">
            <dt className="font-medium text-foreground">{ui.updated}</dt>
            <dd>
              <time dateTime={LEGAL_VERSION}>{updated}</time>
            </dd>
            <dt className="font-medium text-foreground">{ui.controller}</dt>
            <dd>
              {LEGAL_CONTROLLER}
              <span className="block text-xs" data-legal-pending>
                {ui.pending}
              </span>
            </dd>
            <dt className="font-medium text-foreground">{ui.contact}</dt>
            <dd>
              <a
                className="text-primary underline-offset-4 hover:underline"
                href={`mailto:${LEGAL_PRIVACY_EMAIL}`}
              >
                {LEGAL_PRIVACY_EMAIL}
              </a>
            </dd>
          </dl>
          <p className="text-sm leading-relaxed text-foreground">{content.intro}</p>
        </div>
        {content.sections.map((s) => {
          const items = s.p.filter((x) => x.startsWith("• "));
          return (
            <section key={s.h} className="space-y-2">
              <h2 className="font-display text-lg font-semibold text-foreground">{s.h}</h2>
              {s.p
                .filter((x) => !x.startsWith("• "))
                .slice(0, 1)
                .map((x) => (
                  <p key={x} className="text-sm leading-relaxed text-muted-foreground">
                    {x}
                  </p>
                ))}
              {items.length ? (
                <ul className="list-disc space-y-1 pl-5 text-sm leading-relaxed text-muted-foreground">
                  {items.map((x) => (
                    <li key={x}>{x.slice(2)}</li>
                  ))}
                </ul>
              ) : null}
              {s.p
                .filter((x) => !x.startsWith("• "))
                .slice(1)
                .map((x) => (
                  <p key={x} className="text-sm leading-relaxed text-muted-foreground">
                    {x}
                  </p>
                ))}
            </section>
          );
        })}
        <LegalLinks className="border-t border-border pt-6" />
      </main>
    </div>
  );
}

/** Footer links to both documents (login/register and the app shell). */
export function LegalLinks({ className }: { className?: string }) {
  const { locale } = useI18n();
  const ui = LEGAL_UI[isLegalLocale(locale) ? locale : "en"];
  return (
    <nav aria-label={`${ui.privacy} · ${ui.terms}`} className={className} data-legal-links>
      <ul className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <li>
          <Link to="/privacy" className="hover:text-foreground hover:underline">
            {ui.privacy}
          </Link>
        </li>
        <li>
          <Link to="/terms" className="hover:text-foreground hover:underline">
            {ui.terms}
          </Link>
        </li>
      </ul>
    </nav>
  );
}
