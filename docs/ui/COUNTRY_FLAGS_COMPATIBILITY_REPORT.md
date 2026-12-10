# Country flags — compatibility report

## Problem (initial state, main 7df6a600)
Every flag in the app was a Unicode regional-indicator emoji, built in two places:
`countryFlagEmoji()` (`src/lib/profile/taxonomy.ts`) and `flagEmoji()`
(`src/components/publicProfile/PublicProfileView.tsx`), plus five literals in
`LOCALE_OPTIONS` (`src/i18n/config.ts`). Windows ships no flag glyphs (Segoe UI Emoji has
none), so Chrome, Edge and Opera on Windows show the pair as two letters ("BR", "US").

### Inventory (all sites changed)
| Place | File |
|---|---|
| Language selector (header, login, public pages) | `src/components/common/LanguageSelector.tsx` |
| Profile country picker (Radix select) | `src/components/profile/CountrySelect.tsx` |
| Team country picker (native `<select>`) | `src/components/team/CountrySelect.tsx` |
| Team dashboard country | `src/components/team/TeamDashboard.tsx` |
| Team settings language chips | `src/components/team/TeamSettings.tsx` |
| Team finder filters (country chip text, language chips) | `src/components/team/FinderFilterPanel.tsx` |
| Public team page (hero badge, country and language tags) | `src/components/team/PublicTeamView.tsx` |
| Public player profile (hero badge, country tag) | `src/components/publicProfile/PublicProfileView.tsx` |
| Public duel | `src/components/publicProfile/PublicDuel.tsx` |
| Admin user detail (country text) | `src/components/admin/UserDetailDialog.tsx` |

No flags in the Match Importer extension, notifications or rankings.

## Solution
- `public/flags/<iso>.svg`: 249 local SVGs (every `COUNTRY_CODES` entry plus GB/US), from
  `flag-icons` 7.8.0 (MIT, licence in `public/flags/LICENSE-flag-icons.txt`), 4:3. Same-origin,
  no CDN, fetched lazily only when shown.
- `src/components/common/CountryFlag.tsx`: one component, ISO alpha-2 in, `<img>` out; decorative
  (`alt=""`, `aria-hidden`) when the name is written next to it, `alt=<name>` when given a label.
  Unknown code → neutral grey placeholder; empty code → nothing. Never letters, never a wrong flag.
- Data: `LOCALE_OPTIONS[].flagCountry`, `languageOption().flagCountry` carry ISO codes;
  `countryFlagEmoji` and `flagEmoji` were removed.
- Native `<option>` can only show text, so the team country `<select>` lists names only and draws
  the selected country's SVG inside the field; filter chips with text-only labels show the name.
- Stored nationality/country data and logic are unchanged.

## Tests
`src/components/common/__tests__/countryFlag.test.tsx` — asset set = file set; every stored
country and language flag has an asset; SVGs self-contained (no script/external refs, 4:3);
representative catalog (BR PT FR ES US GB DE AR RU); component a11y and fallback; **no
regional-indicator emoji left in `src/`**. Updated: `password.test.ts`, `vgl51PublicProfile.test.tsx`,
`m3TimesF12.test.ts`.

## Visual validation
| Browser | Result | Evidence |
|---|---|---|
| Chrome (Linux, local production build) | 6/6 flag images loaded, 16×12 px | `docs/ui/flags-language-selector-chrome-linux.png` |
| **Chrome 158 Windows (production, gamepro.network, 2026-12-10)** | language menu: BR/US/ES/FR/PT SVGs loaded (`naturalWidth>0`), profile country field shows the SVG flag — no letters | `docs/ui/flags-production-chrome158-windows-profile.jpg` |
| Edge / Firefox / Opera (Windows, Linux) | not available in this environment — **external validation required** | — |

SVG `<img>` rendering does not depend on installed fonts, which is the cause of the Windows
failure; still, only the browsers listed with evidence are claimed as tested.
