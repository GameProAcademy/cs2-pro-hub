/**
 * Public legal page (Privacy Policy / Terms of Use) in the viewer's language, with the app's own
 * language selector. Built for long reading: comfortable measure (~72ch), 16px+ text, clear
 * heading hierarchy, a table of contents (sticky sidebar on desktop, collapsible on mobile) and
 * anchors per section. The header holds only brand and language (no date, controller or contact,
 * owner's decision 2026-12-10). Content: src/lib/legal/docs/*.
 */
import { Link } from "@tanstack/react-router";
import { ArrowUp, ListOrdered } from "lucide-react";
import type { ReactNode } from "react";

import { LanguageSelector } from "@/components/common/LanguageSelector";
import { Brand } from "@/components/layout/Brand";
import { useI18n } from "@/i18n";
import {
  isLegalLocale,
  LEGAL_DOCS,
  LEGAL_UI,
  sectionId,
  type LegalDocId,
  type LegalSection,
} from "@/lib/legal/legalContent";
import { cn } from "@/lib/utils";

function Paragraphs({ p }: { p: string[] }) {
  // group consecutive "• " items into one list; "### " starts a sub-heading
  const out: ReactNode[] = [];
  let list: string[] = [];
  const flush = (k: string) => {
    if (!list.length) return;
    out.push(
      <ul key={`ul-${k}`} className="list-disc space-y-2 pl-6 marker:text-primary">
        {list.map((x) => (
          <li key={x}>{x.slice(2)}</li>
        ))}
      </ul>,
    );
    list = [];
  };
  p.forEach((x, i) => {
    if (x.startsWith("• ")) return void list.push(x);
    flush(String(i));
    if (x.startsWith("### "))
      out.push(
        <h3 key={i} className="pt-2 font-display text-lg font-semibold text-foreground">
          {x.slice(4)}
        </h3>,
      );
    else out.push(<p key={i}>{x}</p>);
  });
  flush("end");
  return <>{out}</>;
}

function Toc({ sections, title }: { sections: LegalSection[]; title: string }) {
  return (
    <nav aria-label={title} data-legal-toc>
      <p className="mb-3 flex items-center gap-2 font-mono text-xs font-semibold uppercase tracking-[0.18em] text-primary">
        <ListOrdered className="size-4" aria-hidden />
        {title}
      </p>
      <ol className="space-y-1 text-sm">
        {sections.map((s, i) => (
          <li key={s.h}>
            <a
              href={`#${sectionId(s.h, i)}`}
              className="block rounded px-2 py-1 leading-snug text-muted-foreground hover:bg-primary/10 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              data-legal-toc-link={sectionId(s.h, i)}
            >
              {s.h}
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}

export function LegalPage({ doc }: { doc: LegalDocId }) {
  const { locale } = useI18n();
  const loc = isLegalLocale(locale) ? locale : "en";
  const ui = LEGAL_UI[loc];
  const content = LEGAL_DOCS[loc][doc];
  return (
    <div className="min-h-screen bg-background" data-legal-page={doc} id="top">
      <header className="sticky top-0 z-20 border-b border-border bg-background/85 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-5 py-3">
          {/* Brand is itself a link: never wrap it in another <a> (React #418). */}
          {/* Owner, 19/12: icon only on the legal pages (no product name next to it). */}
          <Brand to="/" compact />
          <div className="flex items-center gap-2">
            <span className="sr-only">{ui.language}</span>
            <LanguageSelector compact />
          </div>
        </div>
      </header>
      <div className="mx-auto grid max-w-6xl gap-10 px-5 py-10 lg:grid-cols-[minmax(0,1fr)_260px] lg:py-14">
        <main className="min-w-0" lang={loc}>
          <div className="max-w-[72ch] space-y-5">
            <p className="font-mono text-xs uppercase tracking-[0.22em] text-primary">GAMEPRO</p>
            <h1 className="font-display text-3xl font-bold uppercase tracking-tight text-foreground sm:text-4xl">
              {content.title}
            </h1>
            <p className="text-lg leading-8 text-foreground/90" data-legal-intro>
              {content.intro}
            </p>
            <details
              className="rounded-xl border border-border bg-card/60 p-4 lg:hidden"
              data-legal-toc-mobile
            >
              <summary className="cursor-pointer font-semibold text-foreground">{ui.toc}</summary>
              <div className="mt-3">
                <Toc sections={content.sections} title={ui.toc} />
              </div>
            </details>
          </div>
          <div className="mt-10 max-w-[72ch] divide-y divide-border/70">
            {content.sections.map((s, i) => (
              <section
                key={s.h}
                id={sectionId(s.h, i)}
                className="scroll-mt-24 space-y-4 py-8 text-base leading-7 text-muted-foreground first:pt-0"
                data-legal-section
              >
                <h2 className="font-display text-xl font-semibold text-foreground sm:text-2xl">
                  {s.h}
                </h2>
                <Paragraphs p={s.p} />
              </section>
            ))}
          </div>
          <div className="mt-6 max-w-[72ch] space-y-6 border-t border-border pt-6">
            <a
              href="#top"
              className="inline-flex items-center gap-2 text-sm font-semibold text-primary hover:underline"
            >
              <ArrowUp className="size-4" aria-hidden />
              {ui.top}
            </a>
            <LegalLinks />
          </div>
        </main>
        <aside className="hidden lg:block">
          <div className="sticky top-24 max-h-[calc(100vh-8rem)] overflow-y-auto pr-1">
            <Toc sections={content.sections} title={ui.toc} />
          </div>
        </aside>
      </div>
    </div>
  );
}

/** Links to both documents — only on /login, /register and the legal pages themselves. */
export function LegalLinks({ className }: { className?: string }) {
  const { locale } = useI18n();
  const ui = LEGAL_UI[isLegalLocale(locale) ? locale : "en"];
  return (
    <nav aria-label={`${ui.privacy} · ${ui.terms}`} className={className} data-legal-links>
      <ul
        className={cn(
          "flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs text-muted-foreground",
        )}
      >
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
