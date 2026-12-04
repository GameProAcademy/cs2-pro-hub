# Onboarding & Guided Academy 1.0 — production validation

Date: 2026-12-04 (America/Sao_Paulo). App: https://gamepro.network. Account used: the test
account "Teste Cron" (created before the cutoff → grandfathered). No user created, no data
changed, no demo reprocessed.

## Release

| Item                              | Value                                                                                                                        |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| PR #514 (feature)                 | merged `dec395f3`, 5/5 checks green; Lovable synced (`latest_commit_sha` = main); deploy `b29b75ac`; bundle `index-CaH-bpeJ` |
| PR #515 (tutorial target re-find) | merged `68b75887`, 5/5 green; Lovable synced; deploy `abc77ab9`; bundle `index-DdSa8gEJ`                                     |
| Migration                         | none                                                                                                                         |
| Railway / parser                  | unchanged                                                                                                                    |

## Pre-deploy safety check (read-only SQL)

`profiles`: 4 rows, newest `2026-11-17`, **0 created after the cutoff `2026-12-04T04:00Z`** →
no existing account could be gated.

## Results

| Check                                                                                                                                                                                                               | Result                                                                                                                            |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Grandfathered account opens `/dashboard`, `/matches`, `/analysis` (no redirect)                                                                                                                                     | OK                                                                                                                                |
| `/setup` for an active account shows "Configuração concluída" (reason `GRANDFATHERED`)                                                                                                                              | OK                                                                                                                                |
| AI Coach FAB visible for the active account; no setup dock                                                                                                                                                          | OK                                                                                                                                |
| Menu entry "Academia guiada"; `/academy` lists the 6 tutorials                                                                                                                                                      | OK                                                                                                                                |
| Tutorial anchors in the shell (`nav-*`, `bottom-*`, `nav-upload`, `nav-academy`, `header-*`)                                                                                                                        | OK                                                                                                                                |
| `first-steps`: 8 steps, every target spotlighted, completion stored (`completed.first-steps = 1`)                                                                                                                   | OK                                                                                                                                |
| Other tutorials, first run (bundle `index-CaH-bpeJ`): the first step after a route change showed "not visible"                                                                                                      | Found → fixed in #515                                                                                                             |
| After #515 (`index-DdSa8gEJ`): `matches-vs-game` 4/4, `match-room` 3/3, `my-game` 6/6, `training-coach` 3/3, `import-matches` 3/3 — every targeted step spotlighted (the 2 target-less steps are centred by design) | OK                                                                                                                                |
| `/setup` and `/academy` at 320/360/375/390/768/1024/1440/1920 px: no horizontal overflow, no raw keys                                                                                                               | OK                                                                                                                                |
| Other locales visually                                                                                                                                                                                              | Not switched on the real account (the locale is a profile setting); key completeness in the 5 locales is covered by the unit test |

## Not validated in production (PENDENTE)

- The **new-account path** (gate redirect, setup steps, uploads 0→3, PLAYER DATA READY,
  auto-started tutorial): it needs an account created after the cutoff. Creating users and
  uploading demos for a new account were outside the mission's production constraints; the rules
  and the screen model are covered by unit tests. Owner action: create (or let a real new player
  create) an account and follow `/setup`.
- Steam / FACEIT connection inside `/setup` with a new account (same panels as Contas conectadas,
  already validated there).
