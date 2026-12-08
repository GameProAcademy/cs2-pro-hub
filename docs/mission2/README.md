# Missão 2 — Final hardening (UX/UI, auth, onboarding, Coach, Academy)

Prompt: "CS2 PRO HUB — PROMPT MESTRE DE EXECUÇÃO TOTAL" (2026-12-07). The production validation lives in [`PRODUCTION_VALIDATION.md`](PRODUCTION_VALIDATION.md).

## PRs and merges

| PR   | Area                                                                                                                                             | Merge      |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ---------- |
| #517 | Admin sign-out + Brand, map button, Arsenal/history "Ver mais", identity strip removed, DNA radar, notifications, Steam/FACEIT/extension/GC copy | `237d5747` |
| #518 | Coach: Pensando + lock + scroll + timeout, drawer +25%, Meu Treinador / photo / robot, 6 temperaments                                            | `b3160c22` |
| #519 | Full-screen setup, processing + nickname popups, mandatory tours (server progress), Tutorial e Suporte + bug reports                             | `79536323` |
| #520 | 6-char public id, automatic sign-in, auth e-mails in 5 locales, CT vs TR art                                                                     | `03b897d7` |

Each PR merged with **Main required gates** green, including F553. Main after the 4 merges was checked locally: tsc passes and vitest is 3998 passed. The only failure was the Postgres harness, which needs its binaries on PATH and is green in CI.

## Migrations (production, owner-approved in chat on 2026-12-07)

| Version                                            | Content                                                                                                                                                                                                                               | Recorded            |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| `20261207150000_m2_tutorials_and_platform_reports` | `guided_tour_progress` (RLS: own rows) · `demo_problem_reports.kind` (`demo`/`platform`), `job_id`/`attempt_number`/`job_status` nullable, a kind/job CHECK, details ≤ 4000 · RPC `claim_platform_problem_report` (service_role only) | `schema_migrations` |
| `20261207170000_m2_public_id_six_chars`            | `legacy_public_id` (unique) · 6-char generator with an advisory lock · every id moved · CHECK `^[2-9A-HJ-NP-Z]{6}$`                                                                                                                   | `schema_migrations` |

Both migrations were tested first on a disposable PostgreSQL 16:

- applied twice;
- claim, rate limit, kind/job CHECK;
- RLS between two users;
- 4 sessions × 150 concurrent inserts gave 650/650 distinct ids;
- the client cannot change the id.

In production, 5/5 profiles moved to the new format with the old id kept.

## By area

### Admin

- `AdminShell` uses the player-area `Brand` component, so the logo is identical.
- Sign-out lives in the sidebar through the shared `useSignOut` hook: Supabase `signOut`, cache clear, then `/login`.

### E-mails

- `AUTH_COPY` covers pt-BR, en, es, fr and pt-PT.
- `renderAuthEmailMultilang` builds ONE template per kind, switching on `.Data.locale`. `register.tsx` already stores `locale` in the user metadata.
- The files are in `docs/email/supabase-auth/multilang/<kind>.html` plus `.subject.txt`, kept in sync by `authMultilang.test.ts`.
- **Installing them in the Cloud auth settings is a manual step** (see limitations).
- Product e-mails (Steam notices, support) already covered the 5 locales.

### Automatic sign-in

- Supabase Auth was already configured with `persistSession`, `autoRefreshToken` and `detectSessionInUrl`. The root listens to `onAuthStateChange`, and supabase-js serialises refreshes across tabs with its lock.
- What was missing: `/` and `/login` always showed the form.
- Now `/login` resumes the persisted session after `getUser()` validates it with the Auth server:
  - revoked, expired or invalid → `signOut({scope:"local"})` and the form is shown;
  - a valid session goes to the same post-login target (admin → console).
- No password or custom token is stored, and there is no second auth layer.
- Logout keeps its semantics (`signOutEverywhere`, global scope).
- Background research: Supabase Sessions documentation. Access token of about 1 h; refresh tokens rotate and are single-use with a 10 s reuse window; reusing a revoked one terminates the session.

### Setup

- `/setup` is full-screen (`data-setup-fullscreen`).
- The "other ways" cards take the player to the Steam / FACEIT / extension step without leaving the flow.
- `ProcessingOverlay` only shows the **server** state:
  - when it appears: valid matches plus in-flight demos ≥ 3;
  - the bar is `validMatches / required`, never a timer;
  - no close or cancel button;
  - it steps aside when 3 becomes unreachable.
- Nickname: the existing `DemoPlayerIdentity` dialog opens above the overlay.
- Conclusion: an automatic redirect after 2.5 s plus the "Tudo pronto! Ir para o Dashboard" button.

### Academy

- One tutorial per area: `area-*` in `src/lib/academy/registry.ts` (11 areas), plus "Primeiros passos" v2.
- Progress is stored in `guided_tour_progress`.
- Mandatory tours (no close, no Esc, page blocked outside the spotlight) apply only to accounts activated by their matches (`reason === "MATCHES"`). Grandfathered and admin accounts are never forced.

### Tutorial e Suporte

- `/support` (with `/academy` → `/support`) holds the tutorials, the glossary, help and "Relatar um bug".
- "Relatar um bug" uses `reportPlatformProblem`, which writes `demo_problem_reports kind=platform` and e-mails the same inbox.
- Admin list: `SupportReportsPanel` in `/admin/support`.

### Coach

- The client ceiling is 150 s; past it, the "outcome unknown" error is shown and the request id is kept for an idempotent retry.
- Temperaments: estrategista, professor, motivador, exigente, veterano, resenha.
  - `parceiro` maps to motivador and `comandante` to exigente.
  - No production row had them saved; 7 old replies are tagged with them and now show the replacement.

### Public id

- 6 characters from 2–9 and A–Z without I/O: 32^6 ≈ 1.07 billion ids.
- `/p/XXXXX-XXXXX` and `?vs=` resolve through `legacy_public_id`, and the page replaces the address with the new id.

### CT vs TR

- `public/cs2/agents/operators-v3(.webp|-sm.webp)` was cut from the reference with a real alpha channel (rembg isnet + alpha matting, light-fringe cleanup) and centred on the contact line.
- The scene now has a sharp 50/50 split and a top gradient.

### Notifications

- The preferences box is hidden; the cards use the full width.
- **Marketing defaults were NOT switched on**: see limitations.

### Gamers Club / Steam / FACEIT / extension copy

- One `CapabilityList` component in `/setup` and in Contas conectadas.
- The Steam sentence was adjusted to the real scope: the app reads the public Steam profile (name and avatar), so the text says "só o seu perfil público da Steam".
- The FACEIT sentence matches the automatic `enqueueFaceitSync` after connecting.

## Known limitations / owner actions

1. **Auth e-mail templates are not installed** in the Cloud auth settings: there is no tool for that here. Paste each `multilang/<kind>.html` and `<kind>.subject.txt`. Until then, auth e-mails keep the current template.
2. **Marketing consent default not changed.** A pre-ticked consent, with the box hidden, is not valid consent under LGPD/GDPR. The admin campaigns filter on `marketing_consent = true`, so defaulting it to true would create consent the player never gave. The notification categories already default to on. To change this, decide with legal/compliance.
3. **New-account E2E (setup → 3 demos → popup → tours) not run in production**: creating and confirming an account needs an inbox I can't reach. The rules are covered by unit tests.
4. **Real bug report submission not sent in production**: the automatic safety check blocked sending a real e-mail to the support inbox. The DB path was tested locally.
5. Mobile and PWA were checked by width emulation, not on a physical device.
