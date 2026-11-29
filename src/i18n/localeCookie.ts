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

import { isLocale, type Locale } from "./config";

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

/** Same answer on the server (request cookie) and in the browser (document.cookie). */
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

export function writeLocaleCookie(locale: Locale) {
  if (typeof document === "undefined") return;
  document.cookie = `${LOCALE_COOKIE}=${encodeURIComponent(locale)}; Path=/; Max-Age=${ONE_YEAR}; SameSite=Lax`;
}
