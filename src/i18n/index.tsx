/**
 * i18n provider + hooks. Components only ever call `useT()` / `useI18n()`;
 * no component contains language conditionals.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import {
  DEFAULT_LOCALE,
  detectBrowserLocale,
  dictionaries,
  intlTagFor,
  persistLocale,
  readStoredLocale,
  type Locale,
  type TranslationKey,
} from "./config";
import { cookieLocale, requestLocale, writeLocaleCookie } from "./localeCookie";

interface I18nContextValue {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: (key: TranslationKey) => string;
  intlTag: string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export function I18nProvider({
  children,
  initialLocale,
}: {
  children: ReactNode;
  /** Server/test rendering in a given locale; the browser preference still applies after mount. */
  initialLocale?: Locale;
}) {
  // The cookie is read identically on the server and in the browser, so the first client
  // render equals the server HTML (no #418). Tests/SSR helpers may force a locale.
  const [locale, setLocaleState] = useState<Locale>(
    () => initialLocale ?? requestLocale() ?? DEFAULT_LOCALE,
  );

  useEffect(() => {
    if (initialLocale) return;
    const fromCookie = cookieLocale();
    if (fromCookie) return; // the server already rendered this locale
    // First visit without the cookie: decide once, persist for the next server render, and
    // apply it on the next task (this one load may still re-render boundaries client-side).
    const next = readStoredLocale() ?? detectBrowserLocale();
    writeLocaleCookie(next);
    if (next === locale) return;
    const timer = window.setTimeout(() => setLocaleState(next), 0);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (typeof document !== "undefined") document.documentElement.lang = locale;
  }, [locale]);

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    persistLocale(next);
    writeLocaleCookie(next);
  }, []);

  const value = useMemo<I18nContextValue>(() => {
    const dict = dictionaries[locale];
    return {
      locale,
      setLocale,
      intlTag: intlTagFor(locale),
      t: (key) => dict[key] ?? dictionaries[DEFAULT_LOCALE][key] ?? key,
    };
  }, [locale, setLocale]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error("useI18n must be used inside <I18nProvider>");
  return ctx;
}

/** Missão 3: the i18n context when present (pure renderers that also run outside the app). */
export function useOptionalI18n(): I18nContextValue | null {
  return useContext(I18nContext);
}

export function useT(): (key: TranslationKey) => string {
  return useI18n().t;
}

export type { Locale, TranslationKey };
