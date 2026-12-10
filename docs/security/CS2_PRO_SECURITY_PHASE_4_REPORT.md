# CS2 PRO Security Program — Phase 4: rate limiting and anti-abuse (2026-12-10)

Rule of the phase: inventory first, **no parallel or conflicting layer**. Every limit below already
keeps its state in PostgreSQL (the only shared state of the distributed Workers runtime; an
in-memory counter would be a fake limit — see `src/lib/steam/steam.throttle.server.ts:1-13`).
No Redis, no paid service. Definitions were read from the **official** database (`pg_get_functiondef`).

## Inventory (CONFIRMADO in production code/DB)

| Flow                                                                       | Limit                                                                                                        | Where (state)                                                                                                                       |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| Team e-mail invites                                                        | **10/hour and 30/day per inviter, 50 pending per team** — preserved, unchanged                               | `create_team_invite_token` (team_invites)                                                                                           |
| Team invites (other channels)                                              | 10/day + 30 pending per team                                                                                 | `team_require_inviter`                                                                                                              |
| Team applications / tryouts / boards / events / opponents / review actions | 10 open / 20 / 200 / 200 / 100 / 2 open                                                                      | `apply_to_team`, `schedule_team_tryout`, `create_team_board`, `upsert_team_event`, `upsert_team_opponent`, `add_team_review_action` |
| AI Coach                                                                   | 20 player messages/hour + idempotent claim per request                                                       | `src/lib/coach/coachContext.ts:57`, `coach_claim_request`                                                                           |
| Demo problem report / platform report                                      | 5/hour (+ 8 tries/hour)                                                                                      | `src/lib/support/problemReport.ts:18`, `claim_demo_problem_report`, `claim_platform_problem_report`                                 |
| Public support form (signed out)                                           | 3/hour per hashed client, 5/day per e-mail, 60/hour global + honeypot                                        | `public_support_message_record`                                                                                                     |
| FACEIT sign-in start                                                       | 10/min per hashed client, 600/min global                                                                     | `src/lib/faceit/faceit.oauth.server.ts:76-77` (oauth_connection_states)                                                             |
| Steam link                                                                 | 8 attempts/window per user; public callback 20/10 min, 8 invalid/10 min per hashed client; payload size caps | `claim_steam_link_slot`, `steam.throttle.server.ts`, `steam.limits.ts`                                                              |
| Notifications ingest                                                       | ≤ 50 events/call, weekly caps                                                                                | `notification_ingest`                                                                                                               |
| Demo job retry                                                             | `RETRY_LIMIT_REACHED`                                                                                        | `retry_demo_job`                                                                                                                    |
| Parser queue                                                               | global concurrency (`_max_concurrent`)                                                                       | `claim_next_demo_job`                                                                                                               |
| Password sign-in, sign-up, recovery e-mail, OTP/MFA verify, token refresh  | auth server (GoTrue) built-in per-IP limits; e-mail send limit in Lovable Cloud → Users → Advanced           | native, not duplicated                                                                                                              |
| Cron / worker HTTP endpoints                                               | secret-authenticated (`/api/public/*-cron`, `pipeline-worker`)                                               | route handlers                                                                                                                      |

## HTTP 429 + Retry-After

The app's limits are enforced inside **server functions / RPCs**, which the UI maps to localized
messages (e.g. `TEAM_INVITE_RATE_LIMITED`, `REPORT_RATE_LIMITED`, `COACH_RATE_LIMITED`); there is no
public unauthenticated HTTP endpoint that needs a 429 of our own. GoTrue already answers 429 for auth.
Converting the RPC errors into HTTP 429 would change every caller and add a second layer — not done
(NÃO APLICÁVEL to this architecture). Outbound 429s from Steam/FACEIT/OpenRouter are already honoured
(`historyApi.server.ts:92`, `coachProvider.server.ts:364-411`).

## Gaps (evidence-based)

| #   | Gap                                                                                                                              | Evidence               | Severity                                                                                                      | Decision                                                                                                                                                       |
| --- | -------------------------------------------------------------------------------------------------------------------------------- | ---------------------- | ------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| G1  | No per-user rate limit on **demo upload reservations** (`reserve_demo_upload` / `enqueue_demo_job` contain no count/time window) | function bodies (prod) | P1 (cost/abuse: storage + parser queue; bounded by file-size cap, sha256 dedupe and global `_max_concurrent`) | **PENDENTE — owner decision**: `/upload` and `lib/pipeline/*` are frozen; a cap (e.g. N reservations/hour per user) must be approved before touching that flow |
| G2  | Bot sign-up / credential stuffing beyond GoTrue's per-IP limits                                                                  | no CAPTCHA today       | P1                                                                                                            | Phase 3 (Turnstile, free)                                                                                                                                      |

## Changes

None in this phase (no conflicting layer added; invite limits untouched). Status: CONFIRMADO.
