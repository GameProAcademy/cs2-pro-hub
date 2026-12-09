/**
 * Missão 3 (Frente 12) — which countries belong to each team region. The country catalog is the
 * single one of the app (`COUNTRY_CODES`, names via Intl, flags derived from the ISO code in
 * src/lib/profile/taxonomy.ts); this file only groups those codes by TEAM_REGIONS.
 * Uninhabited territories (Antarctica and nearby islands, minor outlying islands) have no region:
 * they are listed only when no region is chosen.
 */
import {
  COUNTRY_CODES,
  countryFlagEmoji,
  countryName,
  type CountryCode,
  type CountryOption,
} from "@/lib/profile/taxonomy";
import type { TEAM_REGIONS } from "@/lib/team/teamCore";

export type TeamRegion = (typeof TEAM_REGIONS)[number];

const GROUPS: Record<TeamRegion, readonly string[]> = {
  south_america: [
    "AR",
    "BO",
    "BR",
    "CL",
    "CO",
    "EC",
    "FK",
    "GF",
    "GY",
    "PE",
    "PY",
    "SR",
    "UY",
    "VE",
  ],
  north_america: [
    "AG",
    "AI",
    "AW",
    "BB",
    "BL",
    "BM",
    "BQ",
    "BS",
    "BZ",
    "CA",
    "CR",
    "CU",
    "CW",
    "DM",
    "DO",
    "GD",
    "GL",
    "GP",
    "GT",
    "HN",
    "HT",
    "JM",
    "KN",
    "KY",
    "LC",
    "MF",
    "MQ",
    "MS",
    "MX",
    "NI",
    "PA",
    "PM",
    "PR",
    "SV",
    "SX",
    "TC",
    "TT",
    "US",
    "VC",
    "VG",
    "VI",
  ],
  europe_west: [
    "AD",
    "AT",
    "AX",
    "BE",
    "CH",
    "DE",
    "DK",
    "ES",
    "FI",
    "FO",
    "FR",
    "GB",
    "GG",
    "GI",
    "IE",
    "IM",
    "IS",
    "IT",
    "JE",
    "LI",
    "LU",
    "MC",
    "MT",
    "NL",
    "NO",
    "PT",
    "SE",
    "SJ",
    "SM",
    "VA",
  ],
  europe_east: [
    "AL",
    "AM",
    "AZ",
    "BA",
    "BG",
    "BY",
    "CY",
    "CZ",
    "EE",
    "GE",
    "GR",
    "HR",
    "HU",
    "LT",
    "LV",
    "MD",
    "ME",
    "MK",
    "PL",
    "RO",
    "RS",
    "RU",
    "SI",
    "SK",
    "TR",
    "UA",
  ],
  asia: [
    "AF",
    "BD",
    "BN",
    "BT",
    "CN",
    "HK",
    "ID",
    "IN",
    "JP",
    "KG",
    "KH",
    "KP",
    "KR",
    "KZ",
    "LA",
    "LK",
    "MM",
    "MN",
    "MO",
    "MV",
    "MY",
    "NP",
    "PH",
    "PK",
    "SG",
    "TH",
    "TJ",
    "TL",
    "TM",
    "TW",
    "UZ",
    "VN",
  ],
  oceania: [
    "AS",
    "AU",
    "CC",
    "CK",
    "CX",
    "FJ",
    "FM",
    "GU",
    "KI",
    "MH",
    "MP",
    "NC",
    "NF",
    "NR",
    "NU",
    "NZ",
    "PF",
    "PG",
    "PN",
    "PW",
    "SB",
    "TK",
    "TO",
    "TV",
    "VU",
    "WF",
    "WS",
  ],
  africa: [
    "AO",
    "BF",
    "BI",
    "BJ",
    "BW",
    "CD",
    "CF",
    "CG",
    "CI",
    "CM",
    "CV",
    "DJ",
    "DZ",
    "EG",
    "EH",
    "ER",
    "ET",
    "GA",
    "GH",
    "GM",
    "GN",
    "GQ",
    "GW",
    "KE",
    "KM",
    "LR",
    "LS",
    "LY",
    "MA",
    "MG",
    "ML",
    "MR",
    "MU",
    "MW",
    "MZ",
    "NA",
    "NE",
    "NG",
    "RE",
    "RW",
    "SC",
    "SD",
    "SH",
    "SL",
    "SN",
    "SO",
    "SS",
    "ST",
    "SZ",
    "TD",
    "TG",
    "TN",
    "TZ",
    "UG",
    "YT",
    "ZA",
    "ZM",
    "ZW",
  ],
  middle_east: ["AE", "BH", "IL", "IQ", "IR", "JO", "KW", "LB", "OM", "PS", "QA", "SA", "SY", "YE"],
};

/** Territories intentionally without a region. */
export const NO_REGION: readonly string[] = ["AQ", "BV", "GS", "HM", "IO", "TF", "UM"];

const REGION_OF = new Map<string, TeamRegion>();
for (const [region, codes] of Object.entries(GROUPS) as Array<[TeamRegion, readonly string[]]>)
  for (const c of codes) REGION_OF.set(c, region);

export function regionOfCountry(code: string): TeamRegion | null {
  return REGION_OF.get(code) ?? null;
}

export function regionCountries(region: TeamRegion): readonly string[] {
  return GROUPS[region];
}

/** Countries for the picker: the chosen region's (or all when none), localized and sorted. */
export function countriesForRegion(region: TeamRegion | null, intlTag: string): CountryOption[] {
  const codes = (COUNTRY_CODES as readonly CountryCode[]).filter(
    (c) => region === null || REGION_OF.get(c) === region,
  );
  return codes
    .map((code) => ({ code, name: countryName(code, intlTag), flag: countryFlagEmoji(code) }))
    .sort((a, b) => a.name.localeCompare(b.name, intlTag));
}

/** Language option: flag of the variant's reference country + the name in the viewer's language. */
const LANGUAGE_FLAG_COUNTRY: Record<string, string> = {
  "pt-BR": "BR",
  "pt-PT": "PT",
  en: "GB",
  es: "ES",
  fr: "FR",
};

export function languageOption(code: string, intlTag: string): { flag: string; name: string } {
  let name = code;
  try {
    name = new Intl.DisplayNames([intlTag], { type: "language" }).of(code) ?? code;
  } catch {
    /* keep the code */
  }
  return {
    flag: countryFlagEmoji(LANGUAGE_FLAG_COUNTRY[code] ?? ""),
    name: name.charAt(0).toLocaleUpperCase(intlTag) + name.slice(1),
  };
}

/**
 * Server-side check for team forms: a known country of the catalog, inside the chosen region.
 * Throws (input validation error) otherwise; returns the input unchanged.
 */
export function assertCountryInRegion<T extends { country: string | null; region: string | null }>(
  v: T,
): T {
  if (v.country === null) return v;
  if (!(COUNTRY_CODES as readonly string[]).includes(v.country))
    throw new Error("TEAM_BAD_COUNTRY");
  if (v.region !== null && REGION_OF.get(v.country) !== v.region)
    throw new Error("TEAM_BAD_COUNTRY");
  return v;
}
