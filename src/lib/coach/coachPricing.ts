/**
 * Anthropic list prices used to ESTIMATE the cost of a Coach reply (the Messages API reports
 * tokens, never money). USD per million tokens, from
 * https://platform.claude.com/docs/en/about-claude/pricing, checked 2026-12-21. The invoice is the
 * Claude Console; update this table when the model or its prices change. A model that is not here
 * has no estimate (null), never a guess.
 */
interface Rate {
  input: number;
  output: number;
  cacheWrite5m: number;
  cacheRead: number;
}

/** Tier by the whole prompt of the request, cache reads and writes included. */
export const LONG_PROMPT_TOKENS = 100_000;

export const ANTHROPIC_PRICES: Readonly<Record<string, { short: Rate; long: Rate }>> = {
  "claude-haiku-5-5": {
    short: { input: 0.1, output: 0.5, cacheWrite5m: 0.125, cacheRead: 0.01 },
    long: { input: 0.5, output: 2.5, cacheWrite5m: 0.625, cacheRead: 0.05 },
  },
};

export function anthropicCostUsd(
  model: string,
  t: { input: number; output: number; cacheRead: number; cacheWrite: number },
): number | null {
  const price = Object.hasOwn(ANTHROPIC_PRICES, model) ? ANTHROPIC_PRICES[model] : undefined;
  if (!price) return null;
  const rate = t.input + t.cacheRead + t.cacheWrite > LONG_PROMPT_TOKENS ? price.long : price.short;
  const usd =
    (t.input * rate.input +
      t.output * rate.output +
      t.cacheRead * rate.cacheRead +
      t.cacheWrite * rate.cacheWrite5m) /
    1_000_000;
  return Number(usd.toFixed(8));
}
