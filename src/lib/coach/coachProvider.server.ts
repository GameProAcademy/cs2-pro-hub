/**
 * AI Coach providers (server only). One chain, configured only by backend env/secrets; the
 * Coach itself (prompts, context, guards) is provider-agnostic. Full guide and activation
 * procedure: docs/ai/AI_MULTIPROVIDER_ARCHITECTURE.md.
 *
 * PRODUCTION chain (owner decision 2026-12-21, set by scripts/cloudflare/production-deploy.mjs):
 *   Anthropic (Claude Haiku 5.5) → OpenRouter → controlled error. OpenAI is not in it.
 * Chain without any env: OpenRouter → Anthropic → OpenAI (each fallback only with its key).
 *   AI_PRIMARY_PROVIDER     "openrouter" (default) | "anthropic" | "openai"
 *   AI_FALLBACK_PROVIDERS   ordered list, default "anthropic,openai"; "none" = no fallback
 *   AI_FALLBACK_PROVIDER    legacy single fallback; "none" always disables every fallback
 *   AI_ANTHROPIC_ENABLED    default on; the provider joins the chain only with ANTHROPIC_API_KEY
 *   AI_OPENAI_ENABLED       default OFF (owner decision 2026-10-29: no OpenAI balance); "true"
 *                           plus OPENAI_API_KEY enables it (or the legacy AI_FALLBACK_PROVIDER=openai)
 *   AI_OPENROUTER_MODEL / AI_ANTHROPIC_MODEL / AI_OPENAI_MODEL   per-provider model
 *   AI_PRIMARY_MODEL / AI_FALLBACK_MODEL                         legacy, still honoured
 *   AI_ANTHROPIC_EFFORT     optional "low" | "medium" | "high" (Anthropic output_config.effort)
 *   AI_TIMEOUT_MS           default 45000 per attempt
 * Keys: OPENROUTER_API_KEY, ANTHROPIC_API_KEY, OPENAI_API_KEY (secrets; never in code/client).
 * A FALLBACK whose key is missing is skipped silently; a missing PRIMARY key is NOT_CONFIGURED.
 * Any model id naming Gemini is refused: Gemini is not used, not even as a silent fallback.
 *
 * Policy (Fase 3.3): at most ONE retry per provider, and only for failures that cannot have
 * produced a billed completion: HTTP 429 (honouring a short Retry-After), 502 and 503, and a
 * connection that was never established (DNS retry, refused, reset before a response,
 * connect timeout). Exponential backoff with jitter. Never retried: our own timeout (the
 * provider may have generated), 4xx other than 429, 500/504, invalid / empty / truncated
 * replies. The next provider is tried only for technical failures (see fallbackAllowed): never
 * after a safety refusal or a rejected request (400/422), which another provider would repeat.
 * A provider failing repeatedly is skipped for a short time (circuit breaker), but never when it
 * is the only provider left. Both failing returns the PRIMARY's stable error code.
 * A reply cut by the token limit, empty, or not valid JSON is a failure, never a reply.
 * Logs carry provider, model, status, code, latency and token/cost metadata only —
 * never message content, prompts or keys.
 */
import { anthropicCostUsd } from "@/lib/coach/coachPricing";

export type CoachProviderName = "openrouter" | "anthropic" | "openai";
export const COACH_PROVIDERS: readonly CoachProviderName[] = ["openrouter", "anthropic", "openai"];

export type CoachProviderError =
  | "COACH_PROVIDER_NOT_CONFIGURED"
  | "COACH_PROVIDER_AUTH_FAILED"
  | "COACH_PROVIDER_RATE_LIMITED"
  | "COACH_PROVIDER_TIMEOUT"
  | "COACH_PROVIDER_FORBIDDEN"
  | "COACH_PROVIDER_MODEL_UNAVAILABLE"
  | "COACH_PROVIDER_NO_CREDITS"
  | "COACH_PROVIDER_UNAVAILABLE"
  | "COACH_PROVIDER_BAD_REQUEST"
  | "COACH_PROVIDER_INVALID_RESPONSE"
  | "COACH_PROVIDER_FAILED"
  | "COACH_PROVIDER_EMPTY"
  | "COACH_PROVIDER_REFUSED"
  | "COACH_PROVIDER_TRUNCATED";

export class CoachProviderFailure extends Error {
  constructor(
    readonly code: CoachProviderError,
    readonly status: number | null = null,
    readonly attempts: CoachAttempt[] = [],
    /** Transport-level cause (error class name only, e.g. "AbortError", "TypeError"). */
    readonly transport: string | null = null,
    /** Milliseconds the provider asked us to wait (Retry-After), when it said so. */
    readonly retryAfterMs: number | null = null,
  ) {
    super(code);
  }
}

export interface CoachProviderConfig {
  provider: CoachProviderName;
  model: string;
}

export interface CoachUsage {
  promptTokens: number | null;
  completionTokens: number | null;
  reasoningTokens: number | null;
  /** Input tokens read from / written to the prompt cache (Anthropic; part of promptTokens). */
  cacheReadTokens?: number | null;
  cacheWriteTokens?: number | null;
  /** USD: reported by the provider (OpenRouter `usage.cost`) or, for Anthropic, estimated from the
   *  tokens and coachPricing.ts; null when neither is available. */
  costUsd: number | null;
}

export interface CoachAttempt {
  provider: CoachProviderName;
  model: string;
  ok: boolean;
  code: CoachProviderError | null;
  status: number | null;
  latencyMs: number;
  /** Error class name when the request never got an HTTP response (timeout / network). */
  transport: string | null;
  /** 0 for the first try, 1 for the (single) retry of a transient failure. */
  retry: number;
}

export interface CoachCompletion {
  content: string;
  provider: CoachProviderName;
  /** Model id the provider reports it used (falls back to the configured id). */
  model: string;
  usage: CoachUsage;
  /** Upstream host that served the request (OpenRouter's `provider` field); null when not reported. */
  upstream: string | null;
  /** Wall time of the answering attempt, in milliseconds. */
  latencyMs: number;
  /** Why the fallback answered; null when the primary did. */
  fallbackReason: CoachProviderError | null;
  attempts: CoachAttempt[];
}

const ENDPOINT: Record<CoachProviderName, string> = {
  openrouter: "https://openrouter.ai/api/v1/chat/completions",
  anthropic: "https://api.anthropic.com/v1/messages",
  openai: "https://api.openai.com/v1/chat/completions",
};
const KEY_ENV: Record<CoachProviderName, string> = {
  openrouter: "OPENROUTER_API_KEY",
  anthropic: "ANTHROPIC_API_KEY",
  openai: "OPENAI_API_KEY",
};
const MODEL_ENV: Record<CoachProviderName, string> = {
  openrouter: "AI_OPENROUTER_MODEL",
  anthropic: "AI_ANTHROPIC_MODEL",
  openai: "AI_OPENAI_MODEL",
};
/** Default model per provider. Anthropic: Claude Haiku 5.5 (official id, no date suffix). */
export const COACH_DEFAULT_MODELS: Readonly<Record<CoachProviderName, string>> = {
  openrouter: "openai/gpt-oss-20b",
  anthropic: "claude-haiku-5-5",
  openai: "gpt-5.6-luna",
};
export const COACH_DEFAULT_FALLBACKS: readonly CoachProviderName[] = ["anthropic", "openai"];
/** Anthropic Messages API version header. */
export const ANTHROPIC_VERSION = "2023-06-01";
export const COACH_DEFAULT_PRIMARY: CoachProviderConfig = {
  provider: "openrouter",
  model: COACH_DEFAULT_MODELS.openrouter,
};
/** Legacy single fallback (AI_FALLBACK_PROVIDER=openai). */
export const COACH_DEFAULT_FALLBACK: CoachProviderConfig = {
  provider: "openai",
  model: COACH_DEFAULT_MODELS.openai,
};
const DEFAULT_TIMEOUT_MS = 45_000;
/** Retries per provider for a transient failure (see isTransient). */
export const MAX_RETRIES = 1;

type Env = Record<string, string | undefined>;

function providerName(value: string | undefined, fallback: CoachProviderName): CoachProviderName {
  const v = value?.trim().toLowerCase();
  if (!v) return fallback;
  if ((COACH_PROVIDERS as readonly string[]).includes(v)) return v as CoachProviderName;
  throw new CoachProviderFailure("COACH_PROVIDER_NOT_CONFIGURED");
}

function modelId(value: string | undefined, fallback: string): string {
  const v = value?.trim() || fallback;
  if (/gemini/i.test(v)) throw new CoachProviderFailure("COACH_PROVIDER_NOT_CONFIGURED");
  return v;
}

const hasKey = (env: Env, p: CoachProviderName) => Boolean(env[KEY_ENV[p]]?.trim());
const flag = (env: Env, name: string) => env[name]?.trim().toLowerCase();

/**
 * The active chain from env; throws NOT_CONFIGURED for an unsupported provider or a Gemini
 * model. The primary is always first (a missing key surfaces as its failure). Fallbacks join
 * only when enabled AND keyed, so a provider without a key or balance is never called — except
 * the legacy explicit AI_FALLBACK_PROVIDER, kept with its original meaning.
 */
export function resolveCoachChain(env: Env): CoachProviderConfig[] {
  const primaryName = providerName(env["AI_PRIMARY_PROVIDER"], COACH_DEFAULT_PRIMARY.provider);
  const legacyFallbackModel = modelId(env["AI_FALLBACK_MODEL"], COACH_DEFAULT_FALLBACK.model);
  for (const p of COACH_PROVIDERS) modelId(env[MODEL_ENV[p]], COACH_DEFAULT_MODELS[p]);
  const model = (p: CoachProviderName, legacy?: string) =>
    modelId(env[MODEL_ENV[p]] ?? legacy, COACH_DEFAULT_MODELS[p]);
  const primary: CoachProviderConfig = {
    provider: primaryName,
    model: model(primaryName, env["AI_PRIMARY_MODEL"]),
  };

  const legacy = flag(env, "AI_FALLBACK_PROVIDER");
  if (legacy === "none") return [primary];
  const list = flag(env, "AI_FALLBACK_PROVIDERS");
  if (list !== undefined && list !== "") {
    if (list === "none") return [primary];
    const names = list
      .split(",")
      .map((n) => n.trim())
      .filter(Boolean)
      .map((n) => providerName(n, primaryName));
    return [primary, ...enabledFallbacks(env, names, primaryName, model)];
  }
  if (legacy) {
    // Legacy explicit single fallback: original semantics (called even when its key is
    // missing, so the attempt is recorded).
    const name = providerName(legacy, COACH_DEFAULT_FALLBACK.provider);
    if (name === primaryName) return [primary];
    return [
      primary,
      { provider: name, model: name === "openai" ? legacyFallbackModel : model(name) },
    ];
  }
  return [primary, ...enabledFallbacks(env, COACH_DEFAULT_FALLBACKS, primaryName, model)];
}

function enabledFallbacks(
  env: Env,
  names: readonly CoachProviderName[],
  primary: CoachProviderName,
  model: (p: CoachProviderName) => string,
): CoachProviderConfig[] {
  const seen = new Set<CoachProviderName>([primary]);
  const out: CoachProviderConfig[] = [];
  for (const p of names) {
    if (seen.has(p)) continue;
    seen.add(p);
    if (!hasKey(env, p)) continue;
    if (p === "anthropic" && flag(env, "AI_ANTHROPIC_ENABLED") === "false") continue;
    if (p === "openai" && flag(env, "AI_OPENAI_ENABLED") !== "true") continue;
    out.push({ provider: p, model: model(p) });
  }
  return out;
}

/**
 * Pure: may the NEXT provider be tried after this failure? Not after a safety refusal or a
 * request the provider rejected as invalid (another provider would refuse or reject it too,
 * and pay for it); yes for every technical failure.
 */
export function fallbackAllowed(failure: CoachProviderFailure): boolean {
  return failure.code !== "COACH_PROVIDER_REFUSED" && failure.code !== "COACH_PROVIDER_BAD_REQUEST";
}

/* ---- circuit breaker (per server instance; best effort, never the only provider) ---- */
const CIRCUIT_THRESHOLD = 3;
const CIRCUIT_OPEN_MS = 60_000;
const TRIPS = new Set<CoachProviderError>([
  "COACH_PROVIDER_TIMEOUT",
  "COACH_PROVIDER_UNAVAILABLE",
  "COACH_PROVIDER_RATE_LIMITED",
  "COACH_PROVIDER_NO_CREDITS",
  "COACH_PROVIDER_AUTH_FAILED",
  "COACH_PROVIDER_MODEL_UNAVAILABLE",
]);

/**
 * After CIRCUIT_THRESHOLD consecutive technical failures a provider is skipped for
 * CIRCUIT_OPEN_MS, so a provider that is down does not add its timeout to every reply. State
 * lives in one server instance only (no shared storage), and a provider is never skipped when
 * it is the last one left in the chain.
 */
export class CoachCircuit {
  private readonly state = new Map<CoachProviderName, { failures: number; openUntil: number }>();

  isOpen(p: CoachProviderName, at: number): boolean {
    const c = this.state.get(p);
    return Boolean(c && c.openUntil > at);
  }

  record(p: CoachProviderName, ok: boolean, code: CoachProviderError | null, at: number): void {
    if (ok) {
      this.state.delete(p);
      return;
    }
    if (!code || !TRIPS.has(code)) return;
    const c = this.state.get(p) ?? { failures: 0, openUntil: 0 };
    c.failures += 1;
    if (c.failures >= CIRCUIT_THRESHOLD) {
      c.openUntil = at + CIRCUIT_OPEN_MS;
      c.failures = 0;
    }
    this.state.set(p, c);
  }
}

/** The instance the player and team Coach share inside one server instance. */
export const sharedCoachCircuit = new CoachCircuit();

function requestBody(
  cfg: CoachProviderConfig,
  messages: CoachMessage[],
  maxTokens: number,
  env: Env,
) {
  if (cfg.provider === "openrouter") {
    return {
      model: cfg.model,
      messages,
      max_tokens: maxTokens,
      // Medium reasoning effort (low ignored sample-size rules in the 2026-10-29 production battery);
      // reasoning text not returned (it shares the token budget).
      reasoning: { effort: "medium", exclude: true },
      // Factual coaching over fixed data: low sampling temperature keeps wording on the facts.
      temperature: 0.2,
      // Latency follows the serving host (production 2026-11-03: 8 hosts for 10 replies,
      // 2.3 s to 22.7 s for similar token counts). Prefer the fastest hosts; the others stay
      // available as fallbacks, so routing never removes availability.
      provider: { sort: "throughput", allow_fallbacks: true },
    };
  }
  if (cfg.provider === "anthropic") return anthropicBody(cfg, messages, maxTokens, env);
  return {
    model: cfg.model,
    messages,
    max_completion_tokens: maxTokens,
    reasoning_effort: "low",
  };
}

/**
 * Anthropic Messages API body. System messages go to `system`; consecutive turns of the same
 * role are merged; a conversation must start with the player, so leading coach turns (history
 * trimmed mid-dialogue) are kept as labelled context in `system` instead of being dropped.
 * Claude Haiku 5.5 rejects non-default temperature/top_p/top_k and assistant prefill, so none
 * is sent (the request always ends with the player's message).
 */
export function anthropicBody(
  cfg: CoachProviderConfig,
  messages: CoachMessage[],
  maxTokens: number,
  env: Env = {},
) {
  const system: string[] = [];
  const turns: Array<{ role: "user" | "assistant"; content: string }> = [];
  for (const m of messages) {
    if (m.role === "system") {
      system.push(m.content);
      continue;
    }
    if (turns.length === 0 && m.role === "assistant") {
      system.push(`Previous coach message in this conversation:\n${m.content}`);
      continue;
    }
    const last = turns.at(-1);
    if (last && last.role === m.role) last.content = `${last.content}\n\n${m.content}`;
    else turns.push({ role: m.role, content: m.content });
  }
  const effort = flag(env, "AI_ANTHROPIC_EFFORT");
  return {
    model: cfg.model,
    max_tokens: maxTokens,
    ...(system.length ? { system: system.join("\n\n") } : {}),
    messages: turns,
    ...(effort === "low" || effort === "medium" || effort === "high"
      ? { output_config: { effort } }
      : {}),
  };
}

/**
 * HTTP status (plus the error text when it names the model) → stable code. A 404, or a 400
 * whose message says the model has no endpoint / is not valid, is MODEL_UNAVAILABLE: the
 * authorised model is never swapped for another one.
 */
export function statusCode(status: number, errorText = ""): CoachProviderError {
  const modelGone =
    /no endpoints found|not a valid model|model[^.]{0,40}(not found|not available|unavailable|does not exist)/i.test(
      errorText,
    );
  // Anthropic answers 400 (not 402) when the credit balance is empty or a spend limit of the
  // organization / workspace is reached. The request is fine: the next provider must be tried.
  const noBudget =
    /credit balance is too low|API usage limits|spend(ing)? limit|billing_error/i.test(errorText);
  if ((status === 400 || status === 429) && noBudget) return "COACH_PROVIDER_NO_CREDITS";
  if (status === 401) return "COACH_PROVIDER_AUTH_FAILED";
  if (status === 403) return "COACH_PROVIDER_FORBIDDEN";
  if (status === 402) return "COACH_PROVIDER_NO_CREDITS";
  if (status === 429) return "COACH_PROVIDER_RATE_LIMITED";
  if (status === 404 || ((status === 400 || status === 422) && modelGone))
    return "COACH_PROVIDER_MODEL_UNAVAILABLE";
  if (status === 408 || status >= 500) return "COACH_PROVIDER_UNAVAILABLE";
  if (status === 400 || status === 422) return "COACH_PROVIDER_BAD_REQUEST";
  return "COACH_PROVIDER_FAILED";
}

/** Runtime codes of a connection that was never established (nothing was sent or billed). */
const CONNECT_CODES =
  /\b(EAI_AGAIN|ECONNREFUSED|ECONNRESET|UND_ERR_CONNECT_TIMEOUT|UND_ERR_SOCKET|ENETUNREACH|EHOSTUNREACH)\b/;

/**
 * Fase 3.5 — pure: could the provider have generated (and billed) a completion for this
 * failure? True for our own timeout and for a connection lost AFTER the request was sent;
 * false when the provider answered with a status (it told us the outcome) or when the
 * connection was never established. An uncertain outcome is NEVER retried automatically.
 */
export function outcomeUncertain(failure: CoachProviderFailure): boolean {
  if (failure.code === "COACH_PROVIDER_TIMEOUT") return true;
  // A failure with attempts carries the transport of the LAST attempt that ran.
  const last = failure.attempts.at(-1);
  const status = last ? last.status : failure.status;
  const transport = last ? last.transport : failure.transport;
  if (transport === "TIMEOUT") return true;
  if (status !== null) return false;
  if (failure.code === "COACH_PROVIDER_NOT_CONFIGURED") return false;
  return !CONNECT_CODES.test(transport ?? "");
}

/** Pure: may this failure be retried once without risking a duplicated, billed completion? */
export function isTransient(failure: CoachProviderFailure): boolean {
  if (failure.code === "COACH_PROVIDER_RATE_LIMITED") return true;
  if (failure.status === 502 || failure.status === 503) return true;
  return (
    failure.code === "COACH_PROVIDER_UNAVAILABLE" &&
    failure.status === null &&
    failure.transport !== "TIMEOUT" &&
    CONNECT_CODES.test(failure.transport ?? "")
  );
}

/** Backoff before retry n (1-based): 400 ms · 2^(n-1) plus up to 250 ms of jitter. */
export function backoffMs(n: number, random: () => number): number {
  return 400 * 2 ** (n - 1) + Math.floor(random() * 250);
}

/** A Retry-After the user can wait for (≤ 4 s); anything longer is not retried. */
export function retryAfterMs(header: string | null): number | null {
  if (!header) return null;
  const seconds = Number(header);
  if (!Number.isFinite(seconds) || seconds < 0) return null;
  return seconds <= 4 ? seconds * 1000 : Infinity;
}

function finite(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/**
 * Diagnosable, secret-free description of a request that never got an HTTP response:
 * error class, the runtime's error code (e.g. ENOTFOUND, ECONNREFUSED,
 * UND_ERR_CONNECT_TIMEOUT) when present, whether our own timeout aborted it, and the
 * first 80 characters of the message with every long token-like run, URL query and
 * "Bearer …" removed. Keys never reach this text (they are only in a header value).
 */
export function transportDetail(error: unknown, timedOut: boolean): string {
  if (timedOut) return "TIMEOUT";
  if (!(error instanceof Error)) return typeof error;
  const own = (error as unknown as { code?: unknown }).code;
  const cause = (error as unknown as { cause?: { code?: unknown } }).cause;
  const code = typeof own === "string" ? own : typeof cause?.code === "string" ? cause.code : null;
  const message = error.message
    .replace(/Bearer\s+\S+/gi, "Bearer [redacted]")
    .replace(/https?:\/\/\S+/gi, "[url]")
    .replace(/\?\S*/g, "")
    .replace(/[A-Za-z0-9_-]{20,}/g, "[redacted]")
    .slice(0, 80);
  return [error.name, code, message].filter(Boolean).join(": ");
}

export interface CoachMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

interface AttemptResult {
  content: string;
  model: string;
  upstream: string | null;
  usage: CoachUsage;
}

async function attempt(
  cfg: CoachProviderConfig,
  messages: CoachMessage[],
  options: { maxTokens: number; env: Env; fetchImpl: typeof fetch; timeoutMs: number },
): Promise<AttemptResult> {
  // Production 2026-10-29: the OpenRouter call failed before any HTTP response with a
  // TypeError (fetch rejects a header value with a line break or other non-printable
  // character, e.g. a key pasted with a trailing newline). Surrounding whitespace is
  // trimmed; anything still outside printable ASCII is a configuration error, reported
  // as such (never as a network failure) and never sent.
  const key = options.env[KEY_ENV[cfg.provider]]?.trim();
  if (!key) throw new CoachProviderFailure("COACH_PROVIDER_NOT_CONFIGURED");
  if (!/^[\x21-\x7e]+$/.test(key)) {
    throw new CoachProviderFailure("COACH_PROVIDER_NOT_CONFIGURED", null, [], "INVALID_KEY_FORMAT");
  }
  const headers: Record<string, string> =
    cfg.provider === "anthropic"
      ? {
          "x-api-key": key,
          "anthropic-version": ANTHROPIC_VERSION,
          "Content-Type": "application/json",
        }
      : { Authorization: `Bearer ${key}`, "Content-Type": "application/json" };
  if (cfg.provider === "openrouter") {
    headers["HTTP-Referer"] = "https://gamepro.network";
    headers["X-Title"] = "CS2 PRO AI Coach";
  }
  // Build the headers before the network call so a header rejected by the runtime is told
  // apart from a network failure (both surface as a TypeError from fetch). The runtime's
  // message can echo the header value, so only the classification is kept.
  try {
    new Headers(headers);
  } catch {
    throw new CoachProviderFailure("COACH_PROVIDER_NOT_CONFIGURED", null, [], "INVALID_HEADER");
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs);
  let response: Response;
  try {
    const send = options.fetchImpl; // called unbound, never as a method of `options`
    response = await send(ENDPOINT[cfg.provider], {
      method: "POST",
      headers,
      body: JSON.stringify(requestBody(cfg, messages, options.maxTokens, options.env)),
      signal: controller.signal,
    });
  } catch (error) {
    // Timeout or transport. Headers were validated above, so this is the network layer.
    const timedOut = controller.signal.aborted;
    throw new CoachProviderFailure(
      timedOut ? "COACH_PROVIDER_TIMEOUT" : "COACH_PROVIDER_UNAVAILABLE",
      null,
      [],
      transportDetail(error, timedOut),
    );
  } finally {
    clearTimeout(timer);
  }
  if (!response.ok) {
    // The error text only classifies (model gone vs bad request); it is never logged or stored.
    let errorText = "";
    try {
      errorText = (await response.text()).slice(0, 2000);
    } catch {
      errorText = "";
    }
    throw new CoachProviderFailure(
      statusCode(response.status, errorText),
      response.status,
      [],
      null,
      retryAfterMs(response.headers.get("retry-after")),
    );
  }
  if (cfg.provider === "anthropic") return parseAnthropic(response, cfg);
  let body: {
    choices?: Array<{ message?: { content?: unknown }; finish_reason?: unknown }>;
    model?: unknown;
    provider?: unknown;
    error?: unknown;
    usage?: {
      prompt_tokens?: unknown;
      completion_tokens?: unknown;
      cost?: unknown;
      completion_tokens_details?: { reasoning_tokens?: unknown };
    };
  };
  try {
    body = (await response.json()) as typeof body;
  } catch {
    throw new CoachProviderFailure("COACH_PROVIDER_INVALID_RESPONSE", response.status);
  }
  // OpenRouter can return HTTP 200 with an error object (e.g. mid-generation failure).
  if (!body || typeof body !== "object" || body.error) {
    throw new CoachProviderFailure("COACH_PROVIDER_INVALID_RESPONSE", response.status);
  }
  const choice = Array.isArray(body.choices) ? body.choices[0] : undefined;
  if (!choice) throw new CoachProviderFailure("COACH_PROVIDER_INVALID_RESPONSE", response.status);
  // A reply cut by the token limit is never shown or stored as if it were complete.
  if (choice.finish_reason === "length") {
    throw new CoachProviderFailure("COACH_PROVIDER_TRUNCATED", response.status);
  }
  if (choice.finish_reason === "content_filter") {
    throw new CoachProviderFailure("COACH_PROVIDER_REFUSED", response.status);
  }
  if (choice.finish_reason === "error") {
    throw new CoachProviderFailure("COACH_PROVIDER_FAILED", response.status);
  }
  const content = choice.message?.content;
  if (typeof content !== "string" || !content.trim()) {
    throw new CoachProviderFailure("COACH_PROVIDER_EMPTY", response.status);
  }
  return {
    content: content.trim(),
    model: typeof body.model === "string" && body.model ? body.model : cfg.model,
    upstream:
      typeof body.provider === "string" && /^[\w .-]{1,40}$/.test(body.provider)
        ? body.provider
        : null,
    usage: {
      promptTokens: finite(body.usage?.prompt_tokens),
      completionTokens: finite(body.usage?.completion_tokens),
      reasoningTokens: finite(body.usage?.completion_tokens_details?.reasoning_tokens),
      costUsd: cfg.provider === "openrouter" ? finite(body.usage?.cost) : null,
    },
  };
}

async function parseAnthropic(
  response: Response,
  cfg: CoachProviderConfig,
): Promise<AttemptResult> {
  let body: {
    type?: unknown;
    content?: Array<{ type?: unknown; text?: unknown }>;
    stop_reason?: unknown;
    model?: unknown;
    usage?: {
      input_tokens?: unknown;
      output_tokens?: unknown;
      cache_read_input_tokens?: unknown;
      cache_creation_input_tokens?: unknown;
    };
  };
  try {
    body = (await response.json()) as typeof body;
  } catch {
    throw new CoachProviderFailure("COACH_PROVIDER_INVALID_RESPONSE", response.status);
  }
  if (!body || typeof body !== "object" || body.type === "error" || !Array.isArray(body.content)) {
    throw new CoachProviderFailure("COACH_PROVIDER_INVALID_RESPONSE", response.status);
  }
  if (body.stop_reason === "refusal") {
    throw new CoachProviderFailure("COACH_PROVIDER_REFUSED", response.status);
  }
  if (body.stop_reason === "max_tokens" || body.stop_reason === "model_context_window_exceeded") {
    throw new CoachProviderFailure("COACH_PROVIDER_TRUNCATED", response.status);
  }
  // Only text blocks are the reply; thinking blocks (if any) are never shown or stored.
  const content = body.content
    .filter((b) => b && b.type === "text" && typeof b.text === "string")
    .map((b) => b.text as string)
    .join("")
    .trim();
  if (!content) throw new CoachProviderFailure("COACH_PROVIDER_EMPTY", response.status);
  const model = typeof body.model === "string" && body.model ? body.model : cfg.model;
  const input = finite(body.usage?.input_tokens);
  const output = finite(body.usage?.output_tokens);
  const cacheRead = finite(body.usage?.cache_read_input_tokens);
  const cacheWrite = finite(body.usage?.cache_creation_input_tokens);
  return {
    content,
    model,
    upstream: null,
    usage: {
      // `input_tokens` excludes cached tokens; the whole prompt is what the other providers report.
      promptTokens: input === null ? null : input + (cacheRead ?? 0) + (cacheWrite ?? 0),
      completionTokens: output,
      reasoningTokens: null,
      cacheReadTokens: cacheRead,
      cacheWriteTokens: cacheWrite,
      costUsd:
        input === null || output === null
          ? null
          : anthropicCostUsd(model, {
              input,
              output,
              cacheRead: cacheRead ?? 0,
              cacheWrite: cacheWrite ?? 0,
            }),
    },
  };
}

function logAttempt(a: CoachAttempt, usage: CoachUsage | null, correlationId?: string) {
  // Operational metadata only: no content, prompt, user id or key.
  console.info("[ai-coach] provider attempt", {
    correlationId: correlationId ?? null,
    retry: a.retry,
    provider: a.provider,
    model: a.model,
    ok: a.ok,
    code: a.code,
    status: a.status,
    latencyMs: a.latencyMs,
    transport: a.transport,
    promptTokens: usage?.promptTokens ?? null,
    completionTokens: usage?.completionTokens ?? null,
    reasoningTokens: usage?.reasoningTokens ?? null,
    cacheReadTokens: usage?.cacheReadTokens ?? null,
    cacheWriteTokens: usage?.cacheWriteTokens ?? null,
    costUsd: usage?.costUsd ?? null,
  });
  // Someone must act (key, permission or budget): an error line of its own, even when the
  // fallback answers and the player notices nothing.
  if (a.code && OPERATOR_ACTION.has(a.code))
    console.error("[ai-coach] provider alert", {
      correlationId: correlationId ?? null,
      provider: a.provider,
      code: a.code,
      status: a.status,
    });
}

/** Failures that do not heal by themselves. */
const OPERATOR_ACTION = new Set<CoachProviderError>([
  "COACH_PROVIDER_NOT_CONFIGURED",
  "COACH_PROVIDER_AUTH_FAILED",
  "COACH_PROVIDER_FORBIDDEN",
  "COACH_PROVIDER_NO_CREDITS",
  "COACH_PROVIDER_MODEL_UNAVAILABLE",
]);

export async function completeCoach(
  messages: CoachMessage[],
  options: {
    maxTokens: number;
    env?: Env;
    fetchImpl?: typeof fetch;
    now?: () => number;
    /** Injected in tests; real backoff otherwise. */
    sleep?: (ms: number) => Promise<void>;
    random?: () => number;
    /** Correlation id for the logs (the request id of the player's message). */
    correlationId?: string;
    /** Circuit breaker state; production callers pass `sharedCoachCircuit`. */
    circuit?: CoachCircuit;
  },
): Promise<CoachCompletion> {
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const random = options.random ?? Math.random;
  const env = options.env ?? (process.env as Env);
  // Never pass the global `fetch` around as a bare reference: called as a method of another
  // object (`options.fetchImpl(...)`) it gets the wrong `this`, and the Cloudflare Workers
  // runtime rejects that with "TypeError: Illegal invocation" before any request is sent
  // (production 2026-10-29). The wrapper always calls it unbound, as `fetch(...)`.
  const fetchImpl: typeof fetch = options.fetchImpl ?? ((input, init) => fetch(input, init));
  const now = options.now ?? Date.now;
  const circuit = options.circuit ?? null;
  const timeoutMs =
    Number(env["AI_TIMEOUT_MS"]) > 0 ? Number(env["AI_TIMEOUT_MS"]) : DEFAULT_TIMEOUT_MS;
  const chain = resolveCoachChain(env);
  const attempts: CoachAttempt[] = [];
  // The reported code is the PRIMARY's: a fallback that cannot help (no balance, not
  // configured) must never be presented as the primary's failure. Every attempt stays in
  // `attempts` for diagnosis.
  let primaryFailure: CoachProviderFailure | null = null;
  let skipped: CoachProviderName | null = null;

  for (const [index, cfg] of chain.entries()) {
    // A provider tripped by repeated failures is skipped while another one remains to try.
    if (circuit && index < chain.length - 1 && circuit.isOpen(cfg.provider, now())) {
      console.info("[ai-coach] provider skipped (circuit open)", {
        correlationId: options.correlationId ?? null,
        provider: cfg.provider,
      });
      skipped ??= cfg.provider;
      continue;
    }
    let stop = false;
    for (let retry = 0; retry <= MAX_RETRIES; retry++) {
      const started = now();
      try {
        const result = await attempt(cfg, messages, {
          maxTokens: options.maxTokens,
          env,
          fetchImpl,
          timeoutMs,
        });
        const record: CoachAttempt = {
          provider: cfg.provider,
          model: cfg.model,
          ok: true,
          code: null,
          status: 200,
          latencyMs: now() - started,
          transport: null,
          retry,
        };
        attempts.push(record);
        logAttempt(record, result.usage, options.correlationId);
        circuit?.record(cfg.provider, true, null, now());
        return {
          content: result.content,
          provider: cfg.provider,
          model: result.model,
          usage: result.usage,
          upstream: result.upstream,
          latencyMs: record.latencyMs,
          fallbackReason:
            cfg === chain[0]
              ? null
              : (primaryFailure?.code ?? (skipped ? "COACH_PROVIDER_UNAVAILABLE" : null)),
          attempts,
        };
      } catch (error) {
        const failure =
          error instanceof CoachProviderFailure
            ? error
            : new CoachProviderFailure("COACH_PROVIDER_FAILED");
        const record: CoachAttempt = {
          provider: cfg.provider,
          model: cfg.model,
          ok: false,
          code: failure.code,
          status: failure.status,
          latencyMs: now() - started,
          transport: failure.transport,
          retry,
        };
        attempts.push(record);
        logAttempt(record, null, options.correlationId);
        circuit?.record(cfg.provider, false, failure.code, now());
        if (cfg === chain[0]) primaryFailure ??= failure;
        // A refusal or a rejected request ends the chain (fallbackAllowed); and if the primary
        // never got to run (circuit open), the first failure that ran is the one reported.
        primaryFailure ??= failure;
        if (!fallbackAllowed(failure)) stop = true;
        // One bounded retry, only for failures that cannot have produced a billed reply.
        const wait =
          failure.retryAfterMs !== null ? failure.retryAfterMs : backoffMs(retry + 1, random);
        if (retry < MAX_RETRIES && isTransient(failure) && Number.isFinite(wait)) {
          await sleep(wait);
          continue;
        }
        break;
      }
    }
    if (stop) break;
  }
  throw new CoachProviderFailure(
    primaryFailure?.code ?? "COACH_PROVIDER_FAILED",
    primaryFailure?.status ?? null,
    attempts,
  );
}
