# ONBOARDING & GUIDED ACADEMY 1.0 — CS2 PRO First Player Experience

Mission: "PROMPT MESTRE — ONBOARDING & GUIDED ACADEMY 1.0" (2026-12-04).

## What it is

A new account goes through **CS2 PRO · Player Initialization** (`/setup`) before the analysis
areas open:

| Step                   | Required        | "Done" comes from                                 |
| ---------------------- | --------------- | ------------------------------------------------- |
| Welcome                | —               | local UX flag (started)                           |
| Steam                  | optional (skip) | server: Steam identity `CONFIRMED` (OpenID)       |
| FACEIT                 | optional (skip) | server: FACEIT link state proven (`isProvenLink`) |
| CS2 PRO Match Importer | optional (skip) | the extension bridge handshake (`env.companion`)  |
| 3 valid matches        | **required**    | server: `getActivationState().validMatches >= 3`  |

When the server reports the account activated while the player is on `/setup`, the
**PLAYER DATA READY** reveal appears; "Ir para o Dashboard" goes to `/dashboard` and starts the
`first-steps` tutorial of the Guided Academy.

## Files

| Area                                                         | File                                                                                        |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------- |
| Config (`REQUIRED_VALID_MATCHES = 3`, cutoff, allowed paths) | `src/config/onboarding.ts`                                                                  |
| Activation rules (pure)                                      | `src/lib/onboarding/activation.ts`                                                          |
| Server state                                                 | `src/lib/onboarding.functions.ts` (`getActivationState`)                                    |
| Gate                                                         | `src/routes/_authenticated/route.tsx` (`ActivationGate`)                                    |
| Setup screen                                                 | `src/components/onboarding/PlayerInitialization.tsx`, `src/routes/_authenticated/setup.tsx` |
| Setup model (pure: resume step, slots)                       | `src/lib/onboarding/setupModel.ts`                                                          |
| Multi-demo uploader (official `submitDemo`)                  | `src/components/onboarding/MultiDemoUploader.tsx`, `src/lib/onboarding/uploadQueue.ts`      |
| Dock / gate error                                            | `src/components/onboarding/SetupDock.tsx`                                                   |
| Telemetry                                                    | `src/lib/onboarding/events.ts`                                                              |
| i18n                                                         | `src/i18n/locales/{onboarding,activation,importExperience,guidedAcademy,tutorialSteps}/*`   |
| Tests                                                        | `src/lib/onboarding/__tests__/onboarding.test.ts`                                           |

See `ARCHITECTURE.md`, `ACTIVATION_RULES.md`, `PRODUCTION_VALIDATION.md` and
`docs/guided-academy/`.

## Not changed

Parser/Railway, demoparser2, RAW/CANONICAL contracts, TUS pipeline, jobs/queue, Match Identity
Resolver, Player Identity Graph, SHA-256 dedup, Steam OpenID, FACEIT, Gamers Club, Score, DNA,
Radar, Raio-X, Arsenal, Replay, Match Room, AI Coach prompt/providers, RLS. No migration.
