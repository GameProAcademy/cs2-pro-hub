/**
 * Missão 3 (Frente 4) — vendor-agnostic marketing contact sync.
 *
 * The app only talks to `MarketingProvider`. Sender is the first adapter; Brevo or Amazon SES
 * (docs/mission3/SENDER_INTEGRATION.md) would be other adapters behind the same interface.
 * Without a token the provider is `not_configured`: no call is made, nothing is simulated, the
 * outbox rows stay pending and the admin panel says so.
 */
export const MARKETING_LOCALES = ["pt-BR", "pt-PT", "en", "es", "fr"] as const;
export type MarketingLocale = (typeof MARKETING_LOCALES)[number];

/** Version of the consent text shown to the player (bump when the text changes). */
export const MARKETING_CONSENT_VERSION = "marketing-v2-2026-12-10";

/** Group (list) per language, by title, in the provider account. */
export const MARKETING_GROUP_TITLES: Record<MarketingLocale, string> = {
  "pt-BR": "CS2 INSIGHTS · Português (Brasil)",
  "pt-PT": "CS2 INSIGHTS · Português (Portugal)",
  en: "CS2 INSIGHTS · English",
  es: "CS2 INSIGHTS · Español",
  fr: "CS2 INSIGHTS · Français",
};

export type ProviderState = "ok" | "not_configured";
/** What a live check of the provider found (token present): usable, rejected token, or down. */
export type ProviderHealth = "ok" | "invalid_token" | "unreachable";

export interface MarketingContact {
  email: string;
  firstName: string | null;
  locale: MarketingLocale;
}

export type SyncOutcome =
  | { ok: true }
  | { ok: false; retryable: boolean; error: string }
  | { ok: false; notConfigured: true };

export interface MarketingProvider {
  readonly name: string;
  readonly state: ProviderState;
  /** Group id per language (missing groups are created only by an explicit admin action). */
  groups(): Promise<Partial<Record<MarketingLocale, string>> | null>;
  /** Creates only the missing language groups; returns null (creates nothing) if the current
   *  groups could not be listed, so a transient failure never duplicates groups. */
  ensureGroups(): Promise<Partial<Record<MarketingLocale, string>> | null>;
  /** Live check of the token/API (one read-only call). */
  health?(): Promise<ProviderHealth>;
  /** Subscribe/update the contact in its language group only (removed from the others). */
  subscribe(contact: MarketingContact): Promise<SyncOutcome>;
  unsubscribe(email: string): Promise<SyncOutcome>;
  /** Right to erasure: delete the contact at the provider. */
  erase(email: string): Promise<SyncOutcome>;
}

export const notConfiguredProvider: MarketingProvider = {
  name: "none",
  state: "not_configured",
  groups: async () => null,
  ensureGroups: async () => null,
  subscribe: async () => ({ ok: false, notConfigured: true }),
  unsubscribe: async () => ({ ok: false, notConfigured: true }),
  erase: async () => ({ ok: false, notConfigured: true }),
};

export function toMarketingLocale(raw: string | null | undefined): MarketingLocale {
  return (MARKETING_LOCALES as readonly string[]).includes(raw ?? "")
    ? (raw as MarketingLocale)
    : "en";
}
