/**
 * VGL 6.0 finishing — React #418 root cause (text variant).
 *
 * The server always rendered pt-BR; a player whose saved locale was another language had the
 * locale switched right after the shell hydrated, while route Suspense boundaries were still
 * dehydrated: those boundaries then hydrated with the new language against pt-BR server HTML
 * ("Hydration failed because the server rendered text didn't match the client", #418).
 *
 * Fix at the source: the locale choice is also kept in a cookie, so the SERVER renders the
 * player's language and the client's first render reads the same cookie — no switch after
 * hydration, no mismatch. The HTML is not cached (Cache-Control: no-cache, max-age=0), so a
 * per-request locale is safe.
 */
import { createIsomorphicFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";

import { isLocale, matchLocale, type Locale } from "./config";

export const LOCALE_COOKIE = "cs2pro_locale";
const ONE_YEAR = 60 * 60 * 24 * 365;

/** The locale in a Cookie header / document.cookie string, or null. */
export function localeFromCookieHeader(header: string | null | undefined): Locale | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name !== LOCALE_COOKIE) continue;
    const value = decodeURIComponent(rest.join("=").trim());
    return isLocale(value) ? value : null;
  }
  return null;
}

/** First supported locale of an Accept-Language header, by q weight (ties keep order). */
export function localeFromAcceptLanguage(header: string | null | undefined): Locale | null {
  if (!header) return null;
  const tags = header
    .split(",")
    .map((part, i) => {
      const [tag, ...params] = part.trim().split(";");
      const q = params.map((p) => p.trim()).find((p) => p.startsWith("q="));
      return { tag: (tag ?? "").trim(), q: q ? Number(q.slice(2)) || 0 : 1, i };
    })
    .filter((x) => x.tag && x.q > 0)
    .sort((a, b) => b.q - a.q || a.i - b.i);
  for (const { tag } of tags) {
    const m = matchLocale(tag);
    if (m) return m;
  }
  return null;
}

/** The saved choice only (cookie), identical on the server and in the browser. */
export const cookieLocale = createIsomorphicFn()
  .server((): Locale | null => {
    try {
      return localeFromCookieHeader(getRequest()?.headers.get("cookie"));
    } catch {
      return null;
    }
  })
  .client((): Locale | null =>
    typeof document === "undefined" ? null : localeFromCookieHeader(document.cookie),
  );

/**
 * The locale of the first render: the saved cookie, else the browser's languages — read from
 * Accept-Language on the server and from navigator.languages in the browser (the same list),
 * so a first visit renders the visitor's language on both sides too.
 */
export const requestLocale = createIsomorphicFn()
  .server((): Locale | null => {
    try {
      const headers = getRequest()?.headers;
      return (
        localeFromCookieHeader(headers?.get("cookie")) ??
        localeFromAcceptLanguage(headers?.get("accept-language"))
      );
    } catch {
      return null;
    }
  })
  .client((): Locale | null => {
    if (typeof document === "undefined") return null;
    const saved = localeFromCookieHeader(document.cookie);
    if (saved) return saved;
    const langs = navigator.languages?.length ? navigator.languages : [navigator.language];
    return localeFromAcceptLanguage(langs.filter(Boolean).join(","));
  });

export function writeLocaleCookie(locale: Locale) {
  if (typeof document === "undefined") return;
  document.cookie = `${LOCALE_COOKIE}=${encodeURIComponent(locale)}; Path=/; Max-Age=${ONE_YEAR}; SameSite=Lax`;
}
