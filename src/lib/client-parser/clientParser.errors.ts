import type { ClientParserEnvelope, ClientParserErrorCode } from "./clientParser.types";

export class ClientParserError extends Error {
  /** Stage at which the error happened (P1.1); a fixed protocol stage name, never free text. */
  constructor(
    readonly code: ClientParserErrorCode,
    readonly stage: string | null = null,
  ) {
    super(code);
    this.name = "ClientParserError";
  }
}

/**
 * P1.1: a PARTIAL result is never resolved as a success. The service rejects with this
 * error, which still carries the envelope and its failures for diagnosis.
 */
export class ClientParserPartialError extends ClientParserError {
  constructor(readonly envelope: ClientParserEnvelope) {
    super("CLIENT_PARSE_PARTIAL", null);
    this.name = "ClientParserPartialError";
  }
}

export function clientParserErrorCode(error: unknown): ClientParserErrorCode {
  return error instanceof ClientParserError ? error.code : "CLIENT_WORKER_FAILED";
}

/** Classifies only recognizable fatal runtime failures; never returns raw diagnostics. */
export function fatalWasmErrorCode(error: unknown): ClientParserErrorCode | null {
  const message = error instanceof Error ? error.message : "";
  if (
    /out of memory|memory allocation failed|failed to (?:grow|allocate) memory|memory\.grow|cannot enlarge memory|unable to grow.*memory/i.test(
      message,
    )
  )
    return "CLIENT_WASM_MEMORY_FAILURE";
  if (error instanceof WebAssembly.RuntimeError) return "CLIENT_WASM_RUNTIME_TRAP";
  return null;
}

export function throwIfFatalWasmError(error: unknown): void {
  const code = fatalWasmErrorCode(error);
  if (code) throw new ClientParserError(code);
}

const IDENTIFIER = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;

/** Only an identifier-shaped first token of a parser error survives (e.g. EntityNotFound). */
export function parserErrorKind(error: unknown): string | null {
  const message = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  const trimmed = message.trim();
  const token = trimmed.split(/[\s:(]/)[0] ?? "";
  if (trimmed.slice(token.length).startsWith("://")) return null;
  return IDENTIFIER.test(token) ? token : null;
}
