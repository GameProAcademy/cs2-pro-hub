/**
 * P1.1 G8 — messages between the coordinator Worker and a disposable step Worker, and the
 * coordinator-side runner that owns the step Worker lifecycle.
 *
 * Lifecycle guarantees (tested in clientParser.stepRunner.test.ts):
 * - at most ONE step Worker exists at a time (no unbounded concurrency);
 * - every step Worker is terminated exactly once: after success, parser error, Worker
 *   error, message error, timeout or abort (cancellation);
 * - after a step settles its handlers are detached and late messages are ignored, so a
 *   late or duplicated message can neither corrupt state nor produce a second result.
 */
import { ClientParserError } from "./clientParser.errors";

export interface ClientStepRequest {
  type: "STEP";
  stepId: string;
  glueSource: string;
  module: WebAssembly.Module | null;
  wasmBytes: ArrayBuffer | null;
  file: File;
  api: string;
  args: unknown[];
  /** Summarize a column table inside the step Worker before posting (G8). */
  summarize?: "COLUMN_TABLE";
}

/**
 * P2 — per-phase diagnostics of one step (measurements only; never part of a result
 * digest or envelope). Times are epoch milliseconds so a laboratory driver can align them
 * with process RSS samples; byte counts are `WebAssembly.Memory.buffer.byteLength` of the
 * step's own instance (linear memory never shrinks, so each value is also the peak so far).
 * `parserPages` is the parser's own memory probe when the artifact exports one:
 * [stage, rows, pagesNow, pagesAtCallStart, pagesAfterParse, pagesAfterRowMajor,
 * pagesAfterSerialization] in 64 KiB pages.
 */
export interface ClientStepPhases {
  startedAt: number;
  instantiatedAt: number;
  wasmBytesAfterInstantiate: number;
  preloadedAt: number;
  wasmBytesAfterPreload: number;
  callEndedAt: number;
  wasmBytesAfterCall: number;
  summarizedAt: number;
  parserPages: number[] | null;
  /** How the value crossed from WASM: per-cell JS values, or the P2 compact columns. */
  transport?: "VALUES" | "COMPACT";
}

export type ClientStepResponse =
  | {
      type: "STEP_RESULT";
      stepId: string;
      value: unknown;
      durationMs: number;
      wasmMemoryBytes: number;
      phases?: ClientStepPhases;
    }
  | {
      type: "STEP_ERROR";
      stepId: string;
      kind: "PARSER" | "TRAP" | "MEMORY" | "PROTOCOL";
      parserErrorKind: string | null;
    };

export interface StepWorkerLike {
  onmessage: ((event: MessageEvent<unknown>) => void) | null;
  onerror: ((event: unknown) => void) | null;
  onmessageerror: ((event: unknown) => void) | null;
  postMessage(message: unknown): void;
  terminate(): void;
}

export interface ClientStepStats {
  created: number;
  terminated: number;
  maxConcurrent: number;
}

export interface ClientStepRunnerOptions {
  createWorker: () => StepWorkerLike;
  timeoutMs: number;
  newStepId?: () => string;
  setTimer?: (callback: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

export interface ClientStepCall {
  glueSource: string;
  module: WebAssembly.Module | null;
  wasmBytes: ArrayBuffer | null;
  file: File;
  api: string;
  args: unknown[];
  summarize?: "COLUMN_TABLE";
}

export interface ClientStepOutcome {
  value: unknown;
  durationMs: number;
  wasmMemoryBytes: number;
  phases: ClientStepPhases | null;
}

const PHASE_NUMBERS = [
  "startedAt",
  "instantiatedAt",
  "wasmBytesAfterInstantiate",
  "preloadedAt",
  "wasmBytesAfterPreload",
  "callEndedAt",
  "wasmBytesAfterCall",
  "summarizedAt",
] as const;

/** Keeps diagnostics only when every field is a finite, non-negative number. */
export function sanitizeStepPhases(value: unknown): ClientStepPhases | null {
  if (!value || typeof value !== "object") return null;
  const item = value as Record<string, unknown>;
  for (const key of PHASE_NUMBERS) {
    const field = item[key];
    if (typeof field !== "number" || !Number.isFinite(field) || field < 0) return null;
  }
  const pages = item["parserPages"];
  const parserPages =
    Array.isArray(pages) &&
    pages.length <= 16 &&
    pages.every((page) => Number.isSafeInteger(page) && (page as number) >= 0)
      ? (pages as number[]).slice()
      : null;
  const out = {} as Record<string, number>;
  for (const key of PHASE_NUMBERS) out[key] = item[key] as number;
  const transport = item["transport"];
  return {
    ...(out as unknown as Omit<ClientStepPhases, "parserPages" | "transport">),
    parserPages,
    ...(transport === "VALUES" || transport === "COMPACT" ? { transport } : {}),
  };
}

/** Error carrying the step Worker's classification back into the coordinator. */
export class ClientStepParserError extends Error {
  constructor(readonly parserErrorKind: string | null) {
    super(parserErrorKind ?? "ParserError");
    this.name = "ClientStepParserError";
  }
}

export class ClientStepRunner {
  readonly stats: ClientStepStats = { created: 0, terminated: 0, maxConcurrent: 0 };
  private active: { abort: (error: ClientParserError) => void } | null = null;
  private live = 0;
  private sequence = 0;

  constructor(private readonly options: ClientStepRunnerOptions) {}

  get activeSteps(): number {
    return this.live;
  }

  /** Terminates the running step Worker, if any (cancellation). */
  abort(error = new ClientParserError("CLIENT_CANCELLED")): void {
    this.active?.abort(error);
  }

  run(call: ClientStepCall): Promise<ClientStepOutcome> {
    if (this.active) return Promise.reject(new ClientParserError("CLIENT_WORKER_FAILED"));
    const setTimer = this.options.setTimer ?? ((cb, ms) => setTimeout(cb, ms));
    const clearTimer =
      this.options.clearTimer ??
      ((handle) => clearTimeout(handle as ReturnType<typeof setTimeout>));
    const stepId = this.options.newStepId?.() ?? `step-${(this.sequence += 1)}`;
    return new Promise<ClientStepOutcome>((resolve, reject) => {
      let settled = false;
      let worker: StepWorkerLike | null = null;
      let timer: unknown = null;
      const finish = (error: unknown, outcome?: ClientStepOutcome) => {
        if (settled) return;
        settled = true;
        if (timer !== null) clearTimer(timer);
        this.active = null;
        if (worker) {
          const current = worker;
          worker = null;
          current.onmessage = null;
          current.onerror = null;
          current.onmessageerror = null;
          try {
            current.terminate();
          } catch {
            /* unreachable from here on either way */
          }
          this.stats.terminated += 1;
          this.live -= 1;
        }
        if (error) reject(error);
        else if (outcome) resolve(outcome);
        else reject(new ClientParserError("CLIENT_WORKER_FAILED"));
      };
      this.active = { abort: (error) => finish(error) };
      try {
        worker = this.options.createWorker();
      } catch {
        finish(new ClientParserError("CLIENT_WORKER_FAILED"));
        return;
      }
      this.stats.created += 1;
      this.live += 1;
      this.stats.maxConcurrent = Math.max(this.stats.maxConcurrent, this.live);
      timer = setTimer(
        () => finish(new ClientParserError("CLIENT_PARSE_TIMEOUT")),
        this.options.timeoutMs,
      );
      worker.onerror = () => finish(new ClientParserError("CLIENT_WORKER_FAILED"));
      worker.onmessageerror = () => finish(new ClientParserError("CLIENT_WORKER_FAILED"));
      worker.onmessage = (event: MessageEvent<unknown>) => {
        const message = event.data as Partial<ClientStepResponse> | null;
        if (!message || typeof message !== "object" || message.stepId !== stepId) return;
        if (message.type === "STEP_RESULT") {
          const result = message as Extract<ClientStepResponse, { type: "STEP_RESULT" }>;
          finish(undefined, {
            value: result.value,
            durationMs: Number.isFinite(result.durationMs) ? result.durationMs : 0,
            wasmMemoryBytes: Number.isFinite(result.wasmMemoryBytes) ? result.wasmMemoryBytes : 0,
            phases: sanitizeStepPhases(result.phases),
          });
        } else if (message.type === "STEP_ERROR") {
          const failure = message as Extract<ClientStepResponse, { type: "STEP_ERROR" }>;
          finish(
            failure.kind === "TRAP"
              ? new ClientParserError("CLIENT_WASM_RUNTIME_TRAP")
              : failure.kind === "MEMORY"
                ? new ClientParserError("CLIENT_WASM_MEMORY_FAILURE")
                : failure.kind === "PROTOCOL"
                  ? new ClientParserError("CLIENT_WORKER_FAILED")
                  : new ClientStepParserError(failure.parserErrorKind ?? null),
          );
        }
      };
      const request: ClientStepRequest = { type: "STEP", stepId, ...call };
      try {
        worker.postMessage(request);
      } catch {
        // A Module that cannot be cloned to this Worker: retry once with the verified bytes.
        if (call.module && call.wasmBytes) {
          try {
            worker.postMessage({ ...request, module: null });
            return;
          } catch {
            /* fall through */
          }
        }
        finish(new ClientParserError("CLIENT_WORKER_FAILED"));
      }
    });
  }
}
