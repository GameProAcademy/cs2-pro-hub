/**
 * AI multi-provider chain: default order, and the production order (Claude first).
 * All network calls are mocked; no real provider is contacted and no credit is used.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  ANTHROPIC_VERSION,
  COACH_DEFAULT_MODELS,
  CoachCircuit,
  CoachProviderFailure,
  anthropicBody,
  completeCoach,
  fallbackAllowed,
  resolveCoachChain,
  statusCode,
  type CoachMessage,
} from "@/lib/coach/coachProvider.server";
import { anthropicCostUsd } from "@/lib/coach/coachPricing";

const msgs: CoachMessage[] = [
  { role: "system", content: 'SYSTEM RULES + PLAYER_FACTS {"kd":1.1}' },
  { role: "user", content: "Como melhorar meu trade?" },
];
const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
const orOk = (content: string) =>
  json(200, {
    choices: [{ message: { content }, finish_reason: "stop" }],
    model: "openai/gpt-oss-20b",
  });
const anOk = (text: string, extra: Record<string, unknown> = {}) =>
  json(200, {
    type: "message",
    role: "assistant",
    model: "claude-haiku-5-5",
    content: [{ type: "text", text }],
    stop_reason: "end_turn",
    usage: { input_tokens: 120, output_tokens: 40 },
    ...extra,
  });
const oaOk = (content: string) =>
  json(200, { choices: [{ message: { content }, finish_reason: "stop" }], model: "gpt-5.6-luna" });

const ALL = {
  OPENROUTER_API_KEY: "or-key",
  ANTHROPIC_API_KEY: "an-key",
  OPENAI_API_KEY: "oa-key",
  AI_OPENAI_ENABLED: "true",
};
const run = (
  fetchImpl: unknown,
  env: Record<string, string | undefined> = ALL,
  extra: { circuit?: CoachCircuit; now?: () => number } = {},
) =>
  completeCoach(msgs, {
    maxTokens: 50,
    env,
    fetchImpl: fetchImpl as typeof fetch,
    now: extra.now ?? (() => 0),
    sleep: async () => {},
    random: () => 0,
    ...(extra.circuit ? { circuit: extra.circuit } : {}),
  });
const url = (f: ReturnType<typeof vi.fn>, i: number) =>
  String((f.mock.calls[i] as unknown as [string])[0]);
const init = (f: ReturnType<typeof vi.fn>, i: number) =>
  (f.mock.calls[i] as unknown as [string, RequestInit])[1];

afterEach(() => vi.restoreAllMocks());

describe("chain configuration (one place, env only)", () => {
  it("default order OpenRouter → Anthropic → OpenAI, each provider only with its key (OpenAI also opt-in)", () => {
    expect(resolveCoachChain(ALL)).toEqual([
      { provider: "openrouter", model: "openai/gpt-oss-20b" },
      { provider: "anthropic", model: "claude-haiku-5-5" },
      { provider: "openai", model: "gpt-5.6-luna" },
    ]);
    expect(COACH_DEFAULT_MODELS.anthropic).toBe("claude-haiku-5-5");
  });

  it("Anthropic without key, or disabled, is not in the chain; OpenAI needs key AND AI_OPENAI_ENABLED", () => {
    expect(resolveCoachChain({ OPENROUTER_API_KEY: "k" }).map((c) => c.provider)).toEqual([
      "openrouter",
    ]);
    expect(
      resolveCoachChain({ ...ALL, AI_ANTHROPIC_ENABLED: "false" }).map((c) => c.provider),
    ).toEqual(["openrouter", "openai"]);
    expect(
      resolveCoachChain({ ...ALL, AI_OPENAI_ENABLED: undefined }).map((c) => c.provider),
    ).toEqual(["openrouter", "anthropic"]);
    expect(resolveCoachChain({ ...ALL, ANTHROPIC_API_KEY: " " }).map((c) => c.provider)).toEqual([
      "openrouter",
      "openai",
    ]);
  });

  it("future switch Anthropic → OpenRouter → OpenAI is configuration only", () => {
    expect(
      resolveCoachChain({
        ...ALL,
        AI_PRIMARY_PROVIDER: "anthropic",
        AI_FALLBACK_PROVIDERS: "openrouter,openai",
      }),
    ).toEqual([
      { provider: "anthropic", model: "claude-haiku-5-5" },
      { provider: "openrouter", model: "openai/gpt-oss-20b" },
      { provider: "openai", model: "gpt-5.6-luna" },
    ]);
  });

  it("per-provider models, legacy names still honoured; 'none' disables every fallback; Gemini refused", () => {
    expect(
      resolveCoachChain({
        ...ALL,
        AI_ANTHROPIC_MODEL: "claude-sonnet-5-5",
        AI_PRIMARY_MODEL: "x/y",
      }),
    ).toEqual([
      { provider: "openrouter", model: "x/y" },
      { provider: "anthropic", model: "claude-sonnet-5-5" },
      { provider: "openai", model: "gpt-5.6-luna" },
    ]);
    expect(resolveCoachChain({ ...ALL, AI_FALLBACK_PROVIDER: "none" })).toHaveLength(1);
    expect(resolveCoachChain({ ...ALL, AI_FALLBACK_PROVIDERS: "none" })).toHaveLength(1);
    expect(() => resolveCoachChain({ ...ALL, AI_ANTHROPIC_MODEL: "gemini-3" })).toThrow(
      CoachProviderFailure,
    );
    expect(() =>
      resolveCoachChain({ ...ALL, AI_FALLBACK_PROVIDERS: "anthropic,google" }),
    ).toThrow();
  });
});

describe("Anthropic adapter (Messages API)", () => {
  it("system → `system`, no sampling params, no prefill, version + x-api-key headers", async () => {
    const f = vi.fn(async () => anOk("Resposta do Claude"));
    const out = await run(f, {
      ANTHROPIC_API_KEY: "an-key",
      AI_PRIMARY_PROVIDER: "anthropic",
    });
    expect(out).toMatchObject({
      provider: "anthropic",
      model: "claude-haiku-5-5",
      content: "Resposta do Claude",
      fallbackReason: null,
      usage: { promptTokens: 120, completionTokens: 40, reasoningTokens: null, costUsd: 0.000032 },
    });
    expect(url(f, 0)).toBe("https://api.anthropic.com/v1/messages");
    const headers = init(f, 0).headers as Record<string, string>;
    expect(headers["x-api-key"]).toBe("an-key");
    expect(headers["anthropic-version"]).toBe(ANTHROPIC_VERSION);
    expect(headers["Authorization"]).toBeUndefined();
    const body = JSON.parse(String(init(f, 0).body));
    expect(body).toEqual({
      model: "claude-haiku-5-5",
      max_tokens: 50,
      system: msgs[0]!.content,
      messages: [{ role: "user", content: msgs[1]!.content }],
    });
    for (const k of ["temperature", "top_p", "top_k", "thinking", "reasoning"])
      expect(body).not.toHaveProperty(k);
  });

  it("player context and language survive the conversion; turns merge; a leading coach turn becomes context", () => {
    const body = anthropicBody(
      { provider: "anthropic", model: "claude-haiku-5-5" },
      [
        { role: "system", content: "facts PT-BR" },
        { role: "assistant", content: "Olá, vamos treinar." },
        { role: "user", content: "a" },
        { role: "user", content: "b" },
        { role: "assistant", content: "c" },
        { role: "user", content: "d" },
      ],
      100,
      { AI_ANTHROPIC_EFFORT: "low" },
    );
    expect(body.system).toContain("facts PT-BR");
    expect(body.system).toContain("Olá, vamos treinar.");
    expect(body.messages).toEqual([
      { role: "user", content: "a\n\nb" },
      { role: "assistant", content: "c" },
      { role: "user", content: "d" },
    ]);
    expect(body.messages.at(-1)!.role).toBe("user");
    expect(body).toMatchObject({ output_config: { effort: "low" } });
  });

  it("stop reasons: max_tokens → TRUNCATED, refusal → REFUSED, no text → EMPTY, error body → INVALID", async () => {
    const env = { ANTHROPIC_API_KEY: "k", AI_PRIMARY_PROVIDER: "anthropic" };
    const cases: Array<[Response, string]> = [
      [anOk("partial", { stop_reason: "max_tokens" }), "COACH_PROVIDER_TRUNCATED"],
      [anOk("", { stop_reason: "refusal" }), "COACH_PROVIDER_REFUSED"],
      [anOk("   "), "COACH_PROVIDER_EMPTY"],
      [
        json(200, { type: "error", error: { type: "overloaded_error" } }),
        "COACH_PROVIDER_INVALID_RESPONSE",
      ],
      [
        json(529, { type: "error", error: { type: "overloaded_error" } }),
        "COACH_PROVIDER_UNAVAILABLE",
      ],
    ];
    for (const [response, code] of cases) {
      const e = await run(
        vi.fn(async () => response),
        env,
      ).catch((x) => x);
      expect(e, code).toBeInstanceOf(CoachProviderFailure);
      expect(e.code).toBe(code);
    }
  });

  it("thinking blocks are never part of the reply", async () => {
    const f = vi.fn(async () =>
      anOk("", {
        content: [
          { type: "thinking", thinking: "secret chain" },
          { type: "text", text: "Só isto." },
        ],
      }),
    );
    const out = await run(f, { ANTHROPIC_API_KEY: "k", AI_PRIMARY_PROVIDER: "anthropic" });
    expect(out.content).toBe("Só isto.");
  });
});

describe("fallback behaviour", () => {
  it("OpenRouter answers: Anthropic and OpenAI are never called", async () => {
    const f = vi.fn(async () => orOk("primary"));
    const out = await run(f);
    expect(out.provider).toBe("openrouter");
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("OpenRouter down (500) → Anthropic answers, reason recorded", async () => {
    const f = vi.fn().mockResolvedValueOnce(json(500, {})).mockResolvedValueOnce(anOk("claude"));
    const out = await run(f);
    expect(out).toMatchObject({
      provider: "anthropic",
      fallbackReason: "COACH_PROVIDER_UNAVAILABLE",
    });
    expect(url(f, 1)).toContain("api.anthropic.com");
  });

  it("429 is retried once on OpenRouter, then Anthropic", async () => {
    const f = vi
      .fn()
      .mockResolvedValueOnce(json(429, {}))
      .mockResolvedValueOnce(json(429, {}))
      .mockResolvedValueOnce(anOk("claude"));
    const out = await run(f);
    expect(out.provider).toBe("anthropic");
    expect(out.attempts.map((a) => `${a.provider}:${a.retry}:${a.code ?? "ok"}`)).toEqual([
      "openrouter:0:COACH_PROVIDER_RATE_LIMITED",
      "openrouter:1:COACH_PROVIDER_RATE_LIMITED",
      "anthropic:0:ok",
    ]);
  });

  it("timeout on OpenRouter → Anthropic (no blind retry of the same request)", async () => {
    const f = vi.fn(async (u: string, i: RequestInit) => {
      if (u.includes("openrouter"))
        return new Promise<Response>((_, reject) =>
          i.signal!.addEventListener("abort", () =>
            reject(new DOMException("aborted", "AbortError")),
          ),
        );
      return anOk("claude");
    });
    const out = await run(f, { ...ALL, AI_TIMEOUT_MS: "5" });
    expect(out.provider).toBe("anthropic");
    expect(out.fallbackReason).toBe("COACH_PROVIDER_TIMEOUT");
    expect(f.mock.calls.filter((c) => String(c[0]).includes("openrouter"))).toHaveLength(1);
  });

  it("OpenRouter and Anthropic down → OpenAI answers; all down → the PRIMARY's code", async () => {
    const f = vi
      .fn()
      .mockResolvedValueOnce(json(500, {}))
      .mockResolvedValueOnce(json(500, {}))
      .mockResolvedValueOnce(oaOk("openai"));
    expect((await run(f)).provider).toBe("openai");

    const down = vi.fn(async () => json(500, {}));
    const e = await run(down).catch((x) => x);
    expect(e.code).toBe("COACH_PROVIDER_UNAVAILABLE");
    expect(e.attempts.map((a: { provider: string }) => a.provider)).toEqual([
      "openrouter",
      "anthropic",
      "openai",
    ]);
  });

  it("missing fallback keys are skipped silently: primary failure reported, no extra calls", async () => {
    const f = vi.fn(async () => json(503, {}));
    const e = await run(f, { OPENROUTER_API_KEY: "k" }).catch((x) => x);
    expect(e.code).toBe("COACH_PROVIDER_UNAVAILABLE");
    expect(f).toHaveBeenCalledTimes(2); // one retry of 503 on OpenRouter, nothing else
    expect(e.attempts.every((a: { provider: string }) => a.provider === "openrouter")).toBe(true);
  });

  it("a safety refusal or a rejected request never falls back (no duplicate spend)", async () => {
    const refusal = vi.fn(async () =>
      json(200, { choices: [{ message: { content: "" }, finish_reason: "content_filter" }] }),
    );
    const e1 = await run(refusal).catch((x) => x);
    expect(e1.code).toBe("COACH_PROVIDER_REFUSED");
    expect(refusal).toHaveBeenCalledTimes(1);

    const bad = vi.fn(async () => json(400, { error: { message: "invalid messages" } }));
    const e2 = await run(bad).catch((x) => x);
    expect(e2.code).toBe("COACH_PROVIDER_BAD_REQUEST");
    expect(bad).toHaveBeenCalledTimes(1);

    expect(fallbackAllowed(new CoachProviderFailure("COACH_PROVIDER_TIMEOUT"))).toBe(true);
    expect(fallbackAllowed(new CoachProviderFailure("COACH_PROVIDER_REFUSED"))).toBe(false);
  });

  it("a short valid answer is an answer (no fallback)", async () => {
    const f = vi.fn(async () => orOk("Ok."));
    expect((await run(f)).content).toBe("Ok.");
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("keys never appear in attempts, errors or logs", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const f = vi.fn().mockResolvedValueOnce(json(500, {})).mockResolvedValueOnce(anOk("x"));
    const out = await run(f);
    const dump = JSON.stringify([out.attempts, info.mock.calls]);
    for (const k of ["or-key", "an-key", "oa-key"]) expect(dump).not.toContain(k);
  });
});

describe("circuit breaker", () => {
  it("after 3 technical failures OpenRouter is skipped for 60 s while a fallback exists, then retried", async () => {
    const circuit = new CoachCircuit();
    let t = 0;
    const now = () => t;
    const f = vi.fn(async (u: string) => (u.includes("openrouter") ? json(500, {}) : anOk("c")));
    for (let i = 0; i < 3; i++) await run(f, ALL, { circuit, now });
    f.mockClear();
    const skipped = await run(f, ALL, { circuit, now });
    expect(skipped.provider).toBe("anthropic");
    expect(skipped.fallbackReason).toBe("COACH_PROVIDER_UNAVAILABLE");
    expect(f.mock.calls.some((c) => String(c[0]).includes("openrouter"))).toBe(false);
    t = 61_000;
    f.mockClear();
    await run(f, ALL, { circuit, now });
    expect(url(f, 0)).toContain("openrouter");
  });

  it("the only provider is never skipped", async () => {
    const circuit = new CoachCircuit();
    const f = vi.fn(async () => json(500, {}));
    for (let i = 0; i < 4; i++)
      await run(f, { OPENROUTER_API_KEY: "k" }, { circuit }).catch(() => null);
    expect(f).toHaveBeenCalledTimes(4);
  });
});

describe("production order: Anthropic → OpenRouter → controlled error (owner decision 2026-12-21)", () => {
  // Same values as AI_VARS in production-deploy.mjs (pinned by production-deploy.test.ts).
  const PROD = {
    ...ALL,
    AI_PRIMARY_PROVIDER: "anthropic",
    AI_FALLBACK_PROVIDERS: "openrouter",
    AI_OPENAI_ENABLED: "false",
  };
  const seq = (...responses: Response[]) => {
    const f = vi.fn();
    for (const res of responses) f.mockResolvedValueOnce(res);
    return f;
  };
  const err = (type: string, message: string) => ({ type: "error", error: { type, message } });

  it("the deployed variables give exactly that chain; OpenAI is out even with a key", () => {
    expect(resolveCoachChain(PROD)).toEqual([
      { provider: "anthropic", model: "claude-haiku-5-5" },
      { provider: "openrouter", model: "openai/gpt-oss-20b" },
    ]);
  });

  it("Claude answers: one call, OpenRouter untouched", async () => {
    const f = seq(anOk("claude"));
    expect((await run(f, PROD)).provider).toBe("anthropic");
    expect(f).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["500", 500, 1, "COACH_PROVIDER_UNAVAILABLE"],
    ["529 overloaded", 529, 1, "COACH_PROVIDER_UNAVAILABLE"],
    ["503 (one retry)", 503, 2, "COACH_PROVIDER_UNAVAILABLE"],
    ["429 (one retry)", 429, 2, "COACH_PROVIDER_RATE_LIMITED"],
    ["401 invalid key", 401, 1, "COACH_PROVIDER_AUTH_FAILED"],
  ])("%s → OpenRouter answers", async (_n, status, calls, reason) => {
    const f = seq(...Array.from({ length: calls }, () => json(status, {})), orOk("fallback"));
    const out = await run(f, PROD);
    expect(out).toMatchObject({ provider: "openrouter", fallbackReason: reason });
    expect(f).toHaveBeenCalledTimes(calls + 1);
  });

  it("no key yet → OpenRouter answers and an operator alert is logged", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const f = seq(orOk("fallback"));
    const out = await run(f, { ...PROD, ANTHROPIC_API_KEY: undefined });
    expect(out).toMatchObject({
      provider: "openrouter",
      fallbackReason: "COACH_PROVIDER_NOT_CONFIGURED",
    });
    expect(error).toHaveBeenCalledWith(
      "[ai-coach] provider alert",
      expect.objectContaining({ provider: "anthropic", code: "COACH_PROVIDER_NOT_CONFIGURED" }),
    );
  });

  it.each([
    "Your credit balance is too low to access the Anthropic API.",
    "You have reached your specified API usage limits. You will regain access on 2027-01-01.",
  ])("HTTP 400 for budget (%s) is NO_CREDITS and falls back", async (message) => {
    const f = seq(json(400, err("invalid_request_error", message)), orOk("fallback"));
    expect(await run(f, PROD)).toMatchObject({
      provider: "openrouter",
      fallbackReason: "COACH_PROVIDER_NO_CREDITS",
    });
  });

  it("a refusal and a really invalid 400 stop at Claude", async () => {
    const refused = seq(anOk("", { stop_reason: "refusal" }));
    expect((await run(refused, PROD).catch((x) => x)).code).toBe("COACH_PROVIDER_REFUSED");
    expect(refused).toHaveBeenCalledTimes(1);
    const bad = seq(json(400, err("invalid_request_error", "messages: at least one message")));
    expect((await run(bad, PROD).catch((x) => x)).code).toBe("COACH_PROVIDER_BAD_REQUEST");
    expect(bad).toHaveBeenCalledTimes(1);
    expect(statusCode(400, "max_tokens: must be greater than 0")).toBe(
      "COACH_PROVIDER_BAD_REQUEST",
    );
  });

  it("both down → Claude's code, two providers tried, no loop", async () => {
    const f = vi.fn(async () => json(500, {}));
    const e = await run(f, PROD).catch((x) => x);
    expect(e.code).toBe("COACH_PROVIDER_UNAVAILABLE");
    expect(f).toHaveBeenCalledTimes(2);
  });
});

describe("Anthropic cost estimate", () => {
  it("uses the tier of the whole prompt, cache included; unknown model → null", () => {
    const t = { input: 100_000, output: 1000, cacheRead: 0, cacheWrite: 0 };
    expect(anthropicCostUsd("claude-haiku-5-5", t)).toBe(0.0105);
    expect(anthropicCostUsd("claude-haiku-5-5", { ...t, cacheRead: 1000 })).toBe(0.05255);
    expect(anthropicCostUsd("claude-other", t)).toBeNull();
  });
});
