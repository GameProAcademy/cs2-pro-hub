/**
 * Profile Experience 2.0 — the five areas of /profile. The area lives in the URL (`?tab=`), so it
 * can be linked, survives a reload and the browser's back button returns to the previous area.
 */
import type { TranslationKey } from "@/i18n/config";

export const PROFILE_TABS = ["overview", "competitive", "accounts", "privacy", "security"] as const;
export type ProfileTab = (typeof PROFILE_TABS)[number];

export const DEFAULT_PROFILE_TAB: ProfileTab = "overview";

/** Unknown values fall back to the overview (undefined keeps the URL clean). */
export function parseProfileTab(value: unknown): ProfileTab | undefined {
  return typeof value === "string" &&
    value !== DEFAULT_PROFILE_TAB &&
    (PROFILE_TABS as readonly string[]).includes(value)
    ? (value as ProfileTab)
    : undefined;
}

export const profileTabKey = (tab: ProfileTab) => `pf2.nav.${tab}` as TranslationKey;
export const profileTabShortKey = (tab: ProfileTab) => `pf2.nav.short.${tab}` as TranslationKey;
