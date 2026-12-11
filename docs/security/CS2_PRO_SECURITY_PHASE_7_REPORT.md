# CS2 PRO Security Program — Phase 7: AI Coach and AI security (2026-12-10)

Provider unchanged: **OpenRouter** (no new fallback, no new cost). References: OWASP Top 10 for LLM
Applications (LLM01 prompt injection, LLM02 sensitive information disclosure, LLM06 excessive
agency, LLM07 system prompt leakage, LLM10 unbounded consumption).

## Map (as built)

| Layer    | Where                                                                                                                                                                                                                     | Trust                                                             |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| Entry    | `sendCoachMessage` (`src/lib/coach.functions.ts`), `requireActiveAccount`                                                                                                                                                 | session must be live, account 'full' (+2nd step when enabled)     |
| Identity | `ownPlayerIds(db, context.userId)` → exactly one player; conversation must have that `player_id`                                                                                                                          | server-decided before reservation / generation                    |
| Quota    | durable reservation (`coach_claim_request`) + 20 player messages / hour                                                                                                                                                   | DB, idempotent per request id                                     |
| Context  | `buildCoachMessages`: ONE system message = rules + `PLAYER_FACTS = <JSON>` + `PLAYER_ADDRESS = <JSON>`; history = caller's own `coach_messages` through RLS (players can insert only role `player`); question = user turn | player text is data (JSON-escaped, `untrustedPlayerText`), rule 6 |
| Model    | OpenRouter chat completions, **no tools / function calling**, max tokens, timeout + circuit breaker, retries only on safe errors                                                                                          | key in server env only                                            |
| Output   | link allowlist → number/source guard (`coachReplyGuard`) → persona filters → **new leak guard**                                                                                                                           | reply never trusted                                               |

## Findings

| ID  | Threat                                                                                       | Evidence                                                                                                                                                                    | Result                                                                                           |
| --- | -------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| C1  | Direct / indirect prompt injection (message, nicknames, moment titles, Steam names, history) | rule 6 + `untrustedPlayerText` + JSON serialisation; history roles from DB (player cannot write `coach` rows: policy `coach_messages_insert_player` with `role = 'player'`) | CONFIRMADO mitigated; tests added                                                                |
| C2  | Cross-user data (ask for another player)                                                     | facts are built only from the caller's player id; model has no DB access/tools                                                                                              | CONFIRMADO                                                                                       |
| C3  | Excessive agency                                                                             | no tools; replies cannot change data                                                                                                                                        | CONFIRMADO                                                                                       |
| C4  | System prompt exfiltration                                                                   | relied on instructions only                                                                                                                                                 | **FIXED**: output guard replaces verbatim rules / data blocks with a fixed refusal (5 languages) |
| C5  | Secret disclosure                                                                            | model never receives secrets; no guard on output                                                                                                                            | **FIXED**: API-key/JWT-shaped strings removed from replies                                       |
| C6  | Unbounded consumption                                                                        | 20/h per player, reservation, token cap, timeout, circuit breaker                                                                                                           | CONFIRMADO; now recorded as `coach.rate_limited`                                                 |
| C7  | Malformed provider response                                                                  | `COACH_PROVIDER_EMPTY`, never falls back to unsanitised text                                                                                                                | CONFIRMADO                                                                                       |

## Tests

`src/lib/coach/__tests__/coachSecurityPhase7.test.ts`: injection strings in facts / address / history /
question stay data; one system message; no secrets in the prompt; leak guard (verbatim rule,
`PLAYER_FACTS =`, keys, JWT) and no false positive on a normal reply; ownership before reservation;
no tools; OpenRouter + timeout. Existing Coach suites (multiprovider, reply guard, reservation) green.

## Production

See program report (one controlled injection prompt with the authorized test account).

Rollback: revert the PR (no migration).
