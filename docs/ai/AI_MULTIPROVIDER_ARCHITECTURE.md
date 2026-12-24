# AI Coach — multi-provider architecture

Production order (owner decision 2026-12-21): **Anthropic (`claude-haiku-5-5`) → OpenRouter
(`openai/gpt-oss-20b`) → controlled error**. OpenAI is off. Applies to the player Coach and to the
team assistant. The order is versioned in `AI_VARS` (`scripts/cloudflare/production-deploy.mjs`)
and applied by every deploy of the Worker `cs2pro-web`; the keys are Worker secrets.

While `ANTHROPIC_API_KEY` is missing or rejected, OpenRouter answers and each reply logs
`[ai-coach] provider alert`. Activation evidence: see "Activation record".

## Where

Single module: `src/lib/coach/coachProvider.server.ts` (server only; dynamically imported by
`src/lib/coach.functions.ts` and `src/lib/team/coach/teamCoach.functions.ts`). The Coach's
prompts, PLAYER_FACTS context, reply guard, language and formatting are unchanged: every provider
receives the same `CoachMessage[]` and returns the same `CoachCompletion`.

| Responsibility        | Implementation                                                                                                                                                          |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Provider interface    | `CoachProviderName`, `CoachProviderConfig`, `CoachCompletion`, `CoachUsage`                                                                                             |
| OpenRouter adapter    | chat/completions, Bearer key, `reasoning.effort=medium`, `temperature 0.2` (unchanged)                                                                                  |
| Anthropic adapter     | `POST https://api.anthropic.com/v1/messages`, `x-api-key`, `anthropic-version: 2023-06-01`, `anthropicBody()` + `parseAnthropic()`                                      |
| OpenAI adapter        | chat/completions, `max_completion_tokens`, `reasoning_effort=low` (unchanged)                                                                                           |
| Router / config       | `resolveCoachChain(env)` — the only place the order is decided                                                                                                          |
| Fallback orchestrator | `completeCoach()`                                                                                                                                                       |
| Error normalization   | `statusCode()`, stable `COACH_PROVIDER_*` codes (new: `COACH_PROVIDER_REFUSED`)                                                                                         |
| Usage / observability | `CoachAttempt[]`, `[ai-coach] provider attempt` logs: provider, model, status, code, latency, tokens, cost when the provider reports it. Never content, prompts or keys |
| Circuit breaker       | `CoachCircuit` / `sharedCoachCircuit` (player Coach)                                                                                                                    |

## Chain

Without any variable (local, staging): OpenRouter → Anthropic → OpenAI, each fallback only with its key.

| Variable                | Default               | Meaning                                                      |
| ----------------------- | --------------------- | ------------------------------------------------------------ |
| `AI_PRIMARY_PROVIDER`   | `openrouter`          | `openrouter` \| `anthropic` \| `openai`                      |
| `AI_FALLBACK_PROVIDERS` | `anthropic,openai`    | ordered fallbacks; `none` = none                             |
| `AI_FALLBACK_PROVIDER`  | —                     | legacy single fallback; `none` disables all fallbacks        |
| `AI_ANTHROPIC_ENABLED`  | on                    | `false` removes Anthropic                                    |
| `AI_OPENAI_ENABLED`     | **off**               | `true` needed (owner decision 2026-10-29: no OpenAI balance) |
| `AI_OPENROUTER_MODEL`   | `openai/gpt-oss-20b`  | (legacy `AI_PRIMARY_MODEL` still honoured for the primary)   |
| `AI_ANTHROPIC_MODEL`    | `claude-haiku-5-5`    |                                                              |
| `AI_OPENAI_MODEL`       | `gpt-5.6-luna`        | (legacy `AI_FALLBACK_MODEL`)                                 |
| `AI_ANTHROPIC_EFFORT`   | unset (model default) | `low` \| `medium` \| `high` → `output_config.effort`         |
| `AI_TIMEOUT_MS`         | 45000                 | per attempt                                                  |

Secrets (Cloudflare Worker `cs2pro-web`, production only; names only, never values in code/docs/logs):
`ANTHROPIC_API_KEY`, `OPENROUTER_API_KEY`. Not in Railway, Supabase, GitHub or Lovable.

A **fallback** joins the chain only when enabled **and** its key is present; a missing key means
it is skipped, never an error for the player. A missing **primary** key is `NOT_CONFIGURED`.
Gemini model ids are refused anywhere.

## Claude Haiku 5.5 compatibility

Checked against the official model page (platform.claude.com/docs/en/models/haiku-5-5/overview)
and the release notes, 2026-12-10:

- id `claude-haiku-5-5` (no date suffix); 1M context; 128K max output;
- non-default `temperature`, `top_p`, `top_k` → HTTP 400: **none are sent**;
- assistant prefill rejected: the request always ends with the player's turn; a leading coach
  turn (history trimmed) is passed as labelled context in `system`, not dropped;
- `budget_tokens` thinking rejected: no `thinking` parameter is sent; `effort` only via
  `AI_ANTHROPIC_EFFORT`;
- reference price (prompts ≤ 100K tokens): US$0.10 / MTok input, US$0.50 / MTok output; higher
  above 100K. `costUsd` is an estimate from `src/lib/coach/coachPricing.ts` (date and source in the
  file); an unknown model has no estimate;
- adaptive thinking is on by default and shares `max_tokens` (player 4096, team 2500).
- The Coach uses no tools/tool calls and no streaming, so neither is converted.

## Retry and fallback rules

- One retry per provider, only when nothing can have been billed: 429 (short Retry-After),
  502/503, connection never established. Backoff 400 ms·2^(n-1) + jitter.
- Next provider after: timeout, transport error, 429, 5xx, 401/402/403, model unavailable,
  invalid/empty/truncated reply.
- **No** next provider after a safety refusal (`content_filter`, Anthropic `stop_reason:
"refusal"` → `COACH_PROVIDER_REFUSED`) or a 400/422 rejection (`BAD_REQUEST`): another provider
  would repeat it and charge for it (`fallbackAllowed`).
- Anthropic answers **HTTP 400** when the credit balance is empty or a spend limit is reached. That
  message is classified as `NO_CREDITS`, so OpenRouter answers instead of the Coach stopping.
- A timeout is never retried on the same provider (it may have been billed).
- Circuit breaker: 3 consecutive technical failures → provider skipped for 60 s within that
  server instance, never when it is the last provider left.
- All failing → the **primary's** code; every attempt kept in `attempts`.

## Budget

Claude Console organization: monthly spend limit **US$ 20** (set 2026-12-21). When the limit is
reached or the credit runs out, OpenRouter takes over by itself. No auto-reload.

## Operations

- **Usage per reply (player Coach):** `coach_messages.context_type`
  (`provider|model|fallback|ms|in|out|cost_usd`). Aggregate, read-only:

```sql
select substring(context_type from 'provider=([a-z]+)') provider, count(*) replies,
  round(100.0*count(*)/sum(count(*)) over (),1) pct,
  percentile_cont(0.5) within group (order by substring(context_type from '[|]ms=([0-9]+)')::int) p50_ms,
  percentile_cont(0.95) within group (order by substring(context_type from '[|]ms=([0-9]+)')::int) p95_ms,
  sum(substring(context_type from '[|]in=([0-9]+)')::int) tokens_in,
  sum(substring(context_type from '[|]out=([0-9]+)')::int) tokens_out,
  sum(substring(context_type from 'cost_usd=([0-9.]+)')::numeric) cost_usd
from coach_messages where context_type like '%provider=%' and created_at > now()-interval '30 days'
group by 1;
```

- **Every attempt, failures and the team assistant:** Workers Logs, `[ai-coach] provider attempt`
  and `[ai-coach] provider alert` (key, permission, budget or model needs action).
- **Invoice:** Claude Console → Spending.
- **Rotate the key:** create a new key in the Console, overwrite the secret `ANTHROPIC_API_KEY` of
  `cs2pro-web` in the Cloudflare dashboard, ask the Coach one question, then disable the old key.
- **Roll back:** set `AI_VARS.AI_PRIMARY_PROVIDER` to `openrouter` and `AI_FALLBACK_PROVIDERS` to
  `anthropic` (or `none`) by PR. Immediate: change the same variables in the dashboard; the next
  deploy restores the versioned values. Deleting the secret also sends everything to OpenRouter.

## Tests

`src/lib/coach/__tests__/multiprovider.test.ts` (19): chain config, future switch, missing keys,
Anthropic body/headers/no sampling params/no prefill, stop reasons, thinking blocks, fallback on
500/429/timeout, three-provider cascade, refusal and 400 stop the chain, no keys in logs, circuit
breaker. Existing `aiCoach.test.ts`, `coachResilience33.test.ts`, `coachIdempotency35.test.ts`
unchanged and passing.

## Activation record

- 2026-12-21: #739 (`a3a00ae9`) put Claude first; secret `ANTHROPIC_API_KEY` added by the owner to the
  Worker `cs2pro-web` (encrypted, production only); Console spend limit US$ 20/month.
- 2026-12-22, production, owner's test account, evidence in `coach_messages.context_type` and Workers Logs:

| Test                                                        | Provider   | Model ms | Tokens in / out | Estimated cost |
| ----------------------------------------------------------- | ---------- | -------- | --------------- | -------------- |
| Last match, pt-BR                                           | anthropic  | 10,826   | 25,564 / 2,473  | US$ 0.0037929  |
| Follow-up in the same conversation                          | anthropic  | 3,481    | 23,941 / 622    | US$ 0.0027051  |
| App in English                                              | anthropic  | 6,726    | 23,843 / 1,295  | US$ 0.0030318  |
| Fallback drill (invalid Claude model for ~1 min → HTTP 404) | openrouter | 2,193    | 14,882 / 108    | US$ 0.0025688  |
| After the drill was undone                                  | anthropic  | 3,021    | 23,933 / 553    | US$ 0.0026698  |

- Timeout, 429, 5xx, 401, budget 400, invalid 400 and refusal are covered by tests with simulated
  responses (`multiprovider.test.ts`), not by production calls.

### Not tested in production (status 2026-12-22)

| Item                                                     | Status         | What exists                                                              |
| -------------------------------------------------------- | -------------- | ------------------------------------------------------------------------ |
| Team assistant answering a real question with Claude     | **NOT TESTED** | Same provider chain in code, unit tests only                             |
| Coach on a phone                                         | **NOT TESTED** | No run on a phone or at a phone width since the provider change          |
| Full regression of the other screens                     | **NOT TESTED** | Required CI gates passed on each PR; that is not a screen-by-screen pass |
| Timeout, 429, 5xx, 401, budget 400, invalid 400, refusal | **SIMULATED**  | `multiprovider.test.ts`; only a 404 was forced in production             |

The activation result covers the player Coach on desktop. It does not cover the three items above.

## Reading time before the model (2026-12-22, solved on 2026-12-24)

Correction: an earlier version of this section gave the distance between the Worker and the database
as the cause of the 9-11 s spent reading data. Distance was a small part.

- **Measured.** With the Worker next to the database (`placement`), the same stage still took 7.9 and
  8.8 s; the `blocks` stage alone took 7.1 s (`[ai-coach] context timing`).
- **Measured.** `blocks` runs nine loaders in parallel. In `pg_stat_statements`, `arsenal_usage_rows`
  averages 4,324 ms over 56 calls (max 7,982 ms, 118,298 buffers per call), `arsenal_kill_rows` 946 ms
  over 64 calls, and one of the direct reads of `round_events` by match and type 1,205 ms over 27 calls.
- **Proven in an isolated PostgreSQL 17.12 with synthetic data.** The read policies of `round_events`,
  `round_players`, `match_participants` and `match_rounds` call `owns_canonical_match(match_id)` for each
  row read. In `arsenal_usage_rows` that repeated check is over 90% of the time. Evidence and
  fix: `docs/database/rls-owned-matches/`.
- **Confirmed by the result.** The same check explained most of the 7.1 s of `blocks`: without it the
  stage took 0.8 s. The share of each loader was not timed.
- **Not measured.** The execution plan of the function in production under a user's session.
- **Cost of `placement`.** The first HTML of a page went from about 45 ms to about 205 ms.
- **Status.** Applied in production on 2026-12-24 at 16:33 (Brasília). One real question afterwards: 1.1 s of
  reading, 11.1 s in total, of which 9.5 s are the model. Record: `docs/database/rls-owned-matches/APPLIED.md`.

## Sources in the reply

The model still cites PLAYER_FACTS paths and the guard still checks them. `coachPlainText.ts` then
removes the paths and writes map names, so the player and the stored message never carry them.
