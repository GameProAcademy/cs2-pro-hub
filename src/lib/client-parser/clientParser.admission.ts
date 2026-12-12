/**
 * P2 — admission control for the browser parser POC (Phase E).
 *
 * Three rules, checked in the page before any Worker is created:
 *   1. the 128 MiB input limit (CLIENT_DEMO_MAX_BYTES) is unchanged and checked first;
 *   2. one heavy parse at a time per origin: every tab, window and service instance of
 *      this origin shares one slot (Web Locks when available, a page-level flag
 *      otherwise), so concurrent parses cannot add up to an out-of-memory;
 *   3. a resource check against an ESTIMATE of the browser memory a parse needs, derived
 *      from the P2 laboratory benchmark (renderer RSS, Chrome 158, Linux). It is never
 *      presented as a measurement: the result carries `basis: "LAB_BENCHMARK_ESTIMATE"`.
 *
 * When the device memory is unknown (navigator.deviceMemory is absent, rounded and capped
 * at 8 by browsers), the check assumes a small device (CLIENT_ASSUMED_DEVICE_MEMORY_GIB).
 * Nothing here talks to a server, and nothing changes the backend pipeline: a refused
 * demo keeps the existing upload flow.
 */
import { ClientParserError } from "./clientParser.errors";
import { CLIENT_DEMO_MAX_BYTES, type ClientParserErrorCode } from "./clientParser.types";

const MIB = 1024 * 1024;
const GIB = 1024 * MIB;

/**
 * Upper-bound model of the renderer peak of one complete parse, as a function of the demo
 * size: peak <= base + perByte × size. Fitted on the P2 final benchmark (maximum of the
 * runs of each demo, then a 15 % margin); see docs/client-parser/P2_ADMISSION_CONTROL.md.
 */
export const CLIENT_PARSE_MEMORY_MODEL = {
  basis: "LAB_BENCHMARK_ESTIMATE",
  source: "docs/client-parser/P2_BENCHMARK_RESULTS.md",
  // P2 final benchmark maxima (renderer RSS): cache 112 MB → 623 MiB, mirage 267 MB →
  // 1116 MiB, nuke 416 MB → 1334 MiB. base + 3.4 × size covers each maximum before the margin.
  baseBytes: 260 * 1024 * 1024,
  perDemoByte: 3.4,
  margin: 1.15,
} as const;

/** Share of the device memory one parse may plan to use. */
export const CLIENT_PARSE_DEVICE_MEMORY_SHARE = 0.5;
/** Device memory assumed when the browser does not report one (conservative). */
export const CLIENT_ASSUMED_DEVICE_MEMORY_GIB = 2;
/** Web Locks name shared by every tab of the origin. */
export const CLIENT_PARSE_LOCK_NAME = "gamepro-client-parser-heavy";

export interface ClientParseAdmissionInput {
  sizeBytes: number;
  /** navigator.deviceMemory as reported (GiB), or null when unavailable. */
  deviceMemoryGiB: number | null;
}

export interface ClientParseAdmission {
  admitted: boolean;
  code: ClientParserErrorCode | null;
  estimate: {
    basis: "LAB_BENCHMARK_ESTIMATE";
    peakBytes: number;
    budgetBytes: number;
    deviceMemory: "REPORTED" | "ASSUMED";
    deviceMemoryGiB: number;
  };
}

export function estimateClientParsePeakBytes(sizeBytes: number): number {
  const model = CLIENT_PARSE_MEMORY_MODEL;
  return Math.ceil((model.baseBytes + model.perDemoByte * sizeBytes) * model.margin);
}

/** Pure decision (no locks): size limit first, then the estimated memory budget. */
export function evaluateClientParseAdmission(
  input: ClientParseAdmissionInput,
): ClientParseAdmission {
  const reported =
    typeof input.deviceMemoryGiB === "number" &&
    Number.isFinite(input.deviceMemoryGiB) &&
    input.deviceMemoryGiB > 0;
  const deviceMemoryGiB = reported
    ? (input.deviceMemoryGiB as number)
    : CLIENT_ASSUMED_DEVICE_MEMORY_GIB;
  const budgetBytes = Math.floor(deviceMemoryGiB * GIB * CLIENT_PARSE_DEVICE_MEMORY_SHARE);
  const valid = Number.isSafeInteger(input.sizeBytes) && input.sizeBytes > 0;
  const peakBytes = valid ? estimateClientParsePeakBytes(input.sizeBytes) : 0;
  const estimate = {
    basis: "LAB_BENCHMARK_ESTIMATE" as const,
    peakBytes,
    budgetBytes,
    deviceMemory: reported ? ("REPORTED" as const) : ("ASSUMED" as const),
    deviceMemoryGiB,
  };
  if (!valid) return { admitted: false, code: "CLIENT_DEMO_INVALID", estimate };
  if (input.sizeBytes > CLIENT_DEMO_MAX_BYTES)
    return { admitted: false, code: "CLIENT_DEMO_TOO_LARGE", estimate };
  if (peakBytes > budgetBytes)
    return { admitted: false, code: "CLIENT_DEMO_RESOURCE_RISK", estimate };
  return { admitted: true, code: null, estimate };
}

export function reportedDeviceMemoryGiB(): number | null {
  const value =
    typeof navigator === "undefined"
      ? undefined
      : (navigator as Navigator & { deviceMemory?: unknown }).deviceMemory;
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
}

type LockManagerLike = {
  request(
    name: string,
    options: { ifAvailable: boolean; mode?: "exclusive" },
    callback: (lock: unknown) => Promise<void> | void,
  ): Promise<unknown>;
};

let pageSlotTaken = false;
let lastLockRelease: Promise<void> = Promise.resolve();

export interface ClientParseSlot {
  /**
   * Resolves true when the origin-wide lock is held (or Web Locks are unavailable), false
   * when another tab or window of the origin holds it; the caller must then stop.
   */
  readonly lock: Promise<boolean>;
  /** Releases the slot; idempotent. */
  release(): void;
}

/**
 * Takes the single heavy-parse slot of this page synchronously, or throws
 * CLIENT_PARSER_BUSY. The origin-wide part (Web Locks, shared by every tab and window; the
 * browser also releases it if a tab closes or crashes) is requested right after, once this
 * page's previous lock is gone, and reported through `lock`.
 */
export function acquireClientParseSlot(
  locks: LockManagerLike | null = defaultLocks(),
): ClientParseSlot {
  if (pageSlotTaken) throw new ClientParserError("CLIENT_PARSER_BUSY");
  pageSlotTaken = true;
  let released = false;
  let releaseLock: () => void = () => {};
  const held = new Promise<void>((resolve) => (releaseLock = resolve));
  let lockSettled: Promise<unknown> = Promise.resolve();
  const lock = !locks
    ? Promise.resolve(true)
    : lastLockRelease.then(
        () =>
          new Promise<boolean>((resolve) => {
            lockSettled = locks
              .request(
                CLIENT_PARSE_LOCK_NAME,
                { ifAvailable: true, mode: "exclusive" },
                (granted) => {
                  // Released already (cancelled before the grant): give the lock back at once.
                  if (!granted || released) {
                    resolve(!!granted && !released);
                    return;
                  }
                  resolve(true);
                  return held;
                },
              )
              .catch(() => resolve(false));
          }),
      );
  // The next acquisition in this page waits until this lock request has fully settled.
  lastLockRelease = lock.then(
    () =>
      lockSettled.then(
        () => undefined,
        () => undefined,
      ),
    () => undefined,
  );
  return {
    lock,
    release: () => {
      if (released) return;
      released = true;
      pageSlotTaken = false;
      releaseLock();
    },
  };
}

function defaultLocks(): LockManagerLike | null {
  const locks =
    typeof navigator === "undefined"
      ? undefined
      : (navigator as Navigator & { locks?: LockManagerLike }).locks;
  return locks && typeof locks.request === "function" ? locks : null;
}

/** Plain-language message for the person, per admission or parse outcome code. */
export function clientParseUserMessage(code: ClientParserErrorCode): string {
  switch (code) {
    case "CLIENT_DEMO_TOO_LARGE":
      return `Esta demo tem mais de ${CLIENT_DEMO_MAX_BYTES / MIB} MiB e não pode ser processada no navegador. Envie-a pelo fluxo normal de upload; ela será processada no servidor.`;
    case "CLIENT_PARSER_BUSY":
      return "Já existe uma demo sendo processada neste navegador (nesta ou em outra aba). Aguarde terminar ou cancele-a antes de começar outra.";
    case "CLIENT_DEMO_RESOURCE_RISK":
      return "Este dispositivo pode não ter memória suficiente para processar esta demo no navegador com segurança. Envie-a pelo fluxo normal de upload; ela será processada no servidor.";
    case "CLIENT_WASM_MEMORY_FAILURE":
      return "O navegador ficou sem memória durante o processamento. Nada foi enviado. Envie a demo pelo fluxo normal de upload.";
    case "CLIENT_PARSE_TIMEOUT":
      return "O processamento demorou mais que o limite e foi interrompido. Envie a demo pelo fluxo normal de upload.";
    case "CLIENT_CANCELLED":
      return "Processamento cancelado. Nenhum recurso ficou em uso; você pode tentar de novo.";
    default:
      return "Não foi possível processar esta demo no navegador. Envie-a pelo fluxo normal de upload.";
  }
}
