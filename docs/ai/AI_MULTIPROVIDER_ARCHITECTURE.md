# AI Coach — multi-provider architecture

Status: **IMPLEMENTED + TESTED (mocks)**. Anthropic and OpenAI are **not active in production**
until their keys exist (see "Activation"). OpenRouter remains the primary and is unchanged.

## Where
Single module: `src/lib/coach/coachProvider.server.ts` (server only; dynamically imported by
`src/lib/coach.functions.ts` and `src/lib/team/coach/teamCoach.functions.ts`). The Coach's
prompts, PLAYER_FACTS context, reply guard, language and formatting are unchanged: every provider
receives the same `CoachMessage[]` and returns the same `CoachCompletion`.

| Responsibility | Implementation |
|---|---|
| Provider interface | `CoachProviderName`, `CoachProviderConfig`, `CoachCompletion`, `CoachUsage` |
| OpenRouter adapter | chat/completions, Bearer key, `reasoning.effort=medium`, `temperature 0.2` (unchanged) |
| Anthropic adapter | `POST https://api.anthropic.com/v1/messages`, `x-api-key`, `anthropic-version: 2023-06-01`, `anthropicBody()` + `parseAnthropic()` |
| OpenAI adapter | chat/completions, `max_completion_tokens`, `reasoning_effort=low` (unchanged) |
| Router / config | `resolveCoachChain(env)` — the only place the order is decided |
| Fallback orchestrator | `completeCoach()` |
| Error normalization | `statusCode()`, stable `COACH_PROVIDER_*` codes (new: `COACH_PROVIDER_REFUSED`) |
| Usage / observability | `CoachAttempt[]`, `[ai-coach] provider attempt` logs: provider, model, status, code, latency, tokens, cost when the provider reports it. Never content, prompts or keys |
| Circuit breaker | `CoachCircuit` / `sharedCoachCircuit` (player Coach) |

## Chain
Default: **OpenRouter → Anthropic (claude-haiku-5-5) → OpenAI**.

| Variable | Default | Meaning |
|---|---|---|
| `AI_PRIMARY_PROVIDER` | `openrouter` | `openrouter` \| `anthropic` \| `openai` |
| `AI_FALLBACK_PROVIDERS` | `anthropic,openai` | ordered fallbacks; `none` = none |
| `AI_FALLBACK_PROVIDER` | — | legacy single fallback; `none` disables all fallbacks (team assistant) |
| `AI_ANTHROPIC_ENABLED` | on | `false` removes Anthropic |
| `AI_OPENAI_ENABLED` | **off** | `true` needed (owner decision 2026-10-29: no OpenAI balance) |
| `AI_OPENROUTER_MODEL` | `openai/gpt-oss-20b` | (legacy `AI_PRIMARY_MODEL` still honoured for the primary) |
| `AI_ANTHROPIC_MODEL` | `claude-haiku-5-5` | |
| `AI_OPENAI_MODEL` | `gpt-5.6-luna` | (legacy `AI_FALLBACK_MODEL`) |
| `AI_ANTHROPIC_EFFORT` | unset (model default) | `low` \| `medium` \| `high` → `output_config.effort` |
| `AI_TIMEOUT_MS` | 45000 | per attempt |

Secrets (Lovable Cloud → Secrets; names only, never values in code/docs/logs):
`OPENROUTER_API_KEY` (exists), `ANTHROPIC_API_KEY` (to create), `OPENAI_API_KEY` (optional).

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
  above 100K. Prices are **not** coded anywhere; `costUsd` is null for Anthropic.
- The Coach uses no tools/tool calls and no streaming, so neither is converted.

## Retry and fallback rules
- One retry per provider, only when nothing can have been billed: 429 (short Retry-After),
  502/503, connection never established. Backoff 400 ms·2^(n-1) + jitter.
- Next provider after: timeout, transport error, 429, 5xx, 401/402/403, model unavailable,
  invalid/empty/truncated reply.
- **No** next provider after a safety refusal (`content_filter`, Anthropic `stop_reason:
  "refusal"` → `COACH_PROVIDER_REFUSED`) or a 400/422 rejection (`BAD_REQUEST`): another provider
  would repeat it and charge for it (`fallbackAllowed`).
- A timeout is never retried on the same provider (it may have been billed).
- Circuit breaker: 3 consecutive technical failures → provider skipped for 60 s within that
  server instance, never when it is the last provider left.
- All failing → the **primary's** code; every attempt kept in `attempts`.

## Activation (owner + operator)
### Anthropic as first fallback
1. claude.ai → Settings → Billing → API Credits (Max plan monthly API credits; they expire at the
   end of each cycle and are separate from chat/Claude Code usage). Link the **correct** Claude
   Console organization — the link cannot be changed by the user afterwards. Do not enable
   auto-reload or buy credits without a separate decision.
2. Console → Billing: confirm the balance. Console → API keys: create a key for the CS2 PRO org.
3. Lovable Cloud → Secrets: add `ANTHROPIC_API_KEY`. Nothing else is needed: the chain becomes
   OpenRouter → Anthropic automatically.
4. Smoke test (one controlled call) and check the `[ai-coach] provider attempt` log line with
   `provider: "anthropic"`. Only then is Anthropic "operational".

### Future: Anthropic as primary
Set `AI_PRIMARY_PROVIDER=anthropic` and `AI_FALLBACK_PROVIDERS=openrouter,openai`. No code change.
Validate with a controlled Coach question before announcing.

### OpenAI as second fallback
`OPENAI_API_KEY` + `AI_OPENAI_ENABLED=true`, only after confirming billing and the model.

## Tests
`src/lib/coach/__tests__/multiprovider.test.ts` (19): chain config, future switch, missing keys,
Anthropic body/headers/no sampling params/no prefill, stop reasons, thinking blocks, fallback on
500/429/timeout, three-provider cascade, refusal and 400 stop the chain, no keys in logs, circuit
breaker. Existing `aiCoach.test.ts`, `coachResilience33.test.ts`, `coachIdempotency35.test.ts`
unchanged and passing.

## Not done / external
- No real Anthropic call: `ANTHROPIC_API_KEY` does not exist yet (owner action above). Anthropic
  must not be called "working in production" until step 4 passes.
- OpenAI stays off by decision.
