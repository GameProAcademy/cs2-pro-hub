import { Sha256 } from "@/lib/pipeline/sha256";

export function stableClientJson(value: unknown): string {
  if (value === undefined) return "null";
  if (Array.isArray(value)) return `[${value.map(stableClientJson).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== undefined)
      // Code-unit order, never localeCompare: digests must not depend on the browser locale.
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${stableClientJson(item)}`).join(",")}}`;
  }
  if (typeof value === "number" && !Number.isFinite(value))
    throw new TypeError("non_finite_number_is_not_serializable");
  return JSON.stringify(value);
}

export function sha256Hex(bytes: Uint8Array): string {
  return new Sha256().update(bytes).hex();
}

export function sha256Text(value: string): string {
  return sha256Hex(new TextEncoder().encode(value));
}

export function computeClientResultDigest<T extends object>(result: T): string {
  const {
    resultDigest: _digest,
    performance: _performance,
    ...deterministic
  } = result as T & {
    resultDigest?: string;
    performance?: unknown;
  };
  const normalized = { ...deterministic } as Record<string, unknown>;
  // P1.1: call durations are operational telemetry, never part of the semantic digest.
  const parser = normalized["parser"];
  if (parser && typeof parser === "object" && !Array.isArray(parser)) {
    const calls = (parser as Record<string, unknown>)["apiCalls"];
    if (Array.isArray(calls))
      normalized["parser"] = {
        ...(parser as Record<string, unknown>),
        apiCalls: calls.map((call) =>
          call && typeof call === "object" && !Array.isArray(call)
            ? { ...(call as Record<string, unknown>), durationMs: null }
            : call,
        ),
      };
  }
  const demo = normalized["demo"];
  if (demo && typeof demo === "object" && !Array.isArray(demo)) {
    const {
      name: _name,
      lastModified: _lastModified,
      ...semanticDemo
    } = demo as Record<string, unknown>;
    // P1.1: the per-run session reference and receipt time are not demo semantics.
    const authorization = semanticDemo["authorization"];
    if (authorization && typeof authorization === "object" && !Array.isArray(authorization)) {
      const {
        authorizationRef: _ref,
        receivedAt: _receivedAt,
        ...semanticAuthorization
      } = authorization as Record<string, unknown>;
      semanticDemo["authorization"] = semanticAuthorization;
    }
    normalized["demo"] = semanticDemo;
  }
  return sha256Text(stableClientJson(normalized));
}
