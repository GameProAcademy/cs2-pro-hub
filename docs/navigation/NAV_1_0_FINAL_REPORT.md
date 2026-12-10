# NAV 1.0 — navigation report

## Initial state (main 7df6a600)
- `src/config/navigation.ts`: six areas (home, matches, game, training, coach, team), sections per
  area; `src/components/layout/AppShell.tsx` listed them all under one label "ANÁLISE"
  (`nav.section.analysis`).
- Times: 11 member sections (+4 player-mode pages) as one flat list, already filtered by the
  server-authorized state (`useTeamNav` → `teamSections`, `src/lib/team/teamNav.ts`).
- Account card: avatar, display name, e-mail, and always-visible "Ver perfil", "Conectar Contas",
  "Sair".
- Header: page title, bell, language, and a black "Analisar meu jogo" button duplicating the green
  sidebar CTA. Mobile header showed the page title. No global search.
- `AreaSections` (section chips) existed in AppShell but was not rendered.

## Architecture
- `src/config/navCatalog.ts` — single catalog: categories, Times groups, search entries, search
  ranking (accent-insensitive; label > word > substring > synonyms > area > route).
- `src/components/layout/AppShell.tsx` — sidebar (expanded / compact), drawer, header, bottom nav.
- `src/components/layout/NavSearch.tsx` — desktop field (always open) + mobile dialog, Ctrl/Cmd+K.
- `src/components/layout/MobileBrandLogo.tsx` — logo in the mobile header.
- Strings: `src/i18n/locales/nav1/*` (5 locales; synonyms per page and language).

## Changes
| Requirement | Implementation |
|---|---|
| Hybrid structure, ANÁLISE removed | PLAYER EXPERIENCE (Início, Partidas, Meu jogo, Treino, Coach), COMPETITIVE (Times), PERSONAL SPACE (Conta), SUPPORT (Tutorial e Suporte, Instalar aplicativo, Admin for admins) |
| Times in 5 groups | 01 Visão geral · 02 Competição · 03 Preparação · 04 Elenco e recrutamento · 05 Operação. Only authorized items; empty groups hidden; active group always open; groups opened by hand persist (`cs2pro.nav.teamGroups`). No team → contextual flat list (Painel do jogador, Buscar Times, Convites, Criar equipe). Permissions unchanged (server is still the authority). |
| Compact account | avatar + nickname + `ID <public_id>`; chevron opens Ver perfil / Conectar contas / Sair. No "Preferências". |
| Desktop search | permanent header field, placeholder "Buscar páginas, ferramentas e recursos...", Ctrl+K/Cmd+K, ↑↓/Enter/Escape, combobox + listbox ARIA, results by permission |
| Duplicated black button | removed on desktop; the green sidebar CTA stays; on mobile the header keeps the analyze icon (the "current action") |
| Mobile header | [menu] [logo] [search] [notifications] [language] [analyze]; logo → /dashboard, 380 ms entrance keyed by route, off with prefers-reduced-motion; desktop keeps the page title |
| Desktop / mobile | sidebar expanded or compact (icons + tooltips, preference in `cs2pro.nav.compact`; compact shows the area's sections as a bar above the page); mobile drawer; five bottom destinations unchanged; Coach via the floating button |

No route, page, permission, RLS, DB or server function was added or changed.

## Tests
`src/config/__tests__/nav1.test.ts` (categories, 11 features in 5 groups, permission filtering,
player mode, active group, every search entry is a real route, permission-filtered search,
multilingual synonyms, key completeness in 5 locales, shell wiring). Existing navigation tests
(`ux15NavRoom`, `vgl5NavCoach`, `ux13MobileA11y`, `vgl54`, `connectedAccounts`, `pendingActions`)
pass unchanged.

## Local visual evidence (production build, mock backend, Chrome Linux)
`docs/navigation/screens/local-*.png` — desktop 1440 (search, account open, compact), mobile 390
(header, search, drawer). Member-mode Times groups are covered by unit tests; production check
below.

## Production (gamepro.network, deploy of main 24b43796, bundle index-C8VBDJbd, 2026-12-10)
Chrome 158 on Windows, account "Teste Cron" (member of a team, with invite/publish permissions):
- sidebar categories `player, competitive, support, personal`; no "ANÁLISE"; header shows the page
  title, the search field and no upload button on desktop;
- Times groups `01…05` present (roster visible because this account may invite/publish); the
  active group opens by itself (`/team` → 01, `/team/opponents` → 02);
- Ctrl+K → "adversa" → "Adversários · Times · COMPETITIVO" → Enter opened `/team/opponents`;
- compact account: "Teste Cron · ID VVHH3Y".
Evidence: `screens/nav-production-chrome158-windows-search.jpg`, `screens/nav-production-chrome158-windows-team-group.jpg`.
Not verified in production: a phone (the window could not be resized from this session) — the mobile
layout is verified on the local production build (`screens/local-mobile-390*.png`); a user without a team
in production (unit-tested; local build screenshot).

## Follow-up found in production
The PWA banner sat over the Coach message field on a 698 px-high desktop window. Fixed by keeping the
banner off pages with a bottom composer (`/coach`, `/team/coach`).
