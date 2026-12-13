// CS2 PRO PARSER LAB 3.0 — experiment H: capacity check BEFORE engine B starts (lab only,
// never the official app). Estimates the browser memory and time of one engine-B run from the
// demo size, using the lab's own measurements, and compares them with what the browser reports
// about the machine. It never blocks silently: it recommends, and asks for confirmation when the
// risk is high. All numbers are documented in docs/parser-lab/PARSER_LAB_3_OPTIMIZATION_REPORT.md.

export interface CapacityInput {
  demoBytes: number;
  /** navigator.deviceMemory (GiB, rounded/capped by the browser) or null when unavailable */
  deviceMemoryGiB: number | null;
  cores: number | null;
  /** median engine-B milliseconds per MB measured for THIS environment, if any */
  measuredMsPerMB: number | null;
}

export interface CapacityAdvice {
  estimatedPeakBrowserBytes: number;
  estimatedSeconds: number;
  estimateSource: string;
  level: "ok" | "caution" | "high-risk" | "unknown";
  message: string;
}

const MB = 1_000_000;
const GiB = 1024 ** 3;

/**
 * Peak resident memory of ALL browser processes during one engine-B run (Linux /proc, Chrome
 * 158, binary + stream, bounded): test60 2.32 GiB, cache112 2.29 GiB, faceit266 4.05 GiB,
 * nuke415 5.28 GiB (PERFORMANCE_HARDENING_TRACKER.md and Lab 3.0 phase 2). Up to 112 MB the peak
 * is ~2.3 GiB (Pyodide runtime + pandas + the official code's objects); above it, ~11 MiB per MB.
 * The estimate is deliberately on the high side.
 */
export function estimatePeakBrowserBytes(demoBytes: number): number {
  const mb = demoBytes / MB;
  return Math.round((2.45 + Math.max(0, mb - 112) * 0.0115) * GiB);
}

/** Edge on a 20-thread Windows machine: ~0.75 s/MB (Lab 2.0/3.0); slower machines take longer. */
const DEFAULT_MS_PER_MB = 750;

export function adviseCapacity(input: CapacityInput): CapacityAdvice {
  const peak = estimatePeakBrowserBytes(input.demoBytes);
  const msPerMB = input.measuredMsPerMB ?? DEFAULT_MS_PER_MB;
  const coreFactor = input.cores && input.cores < 4 ? 1.6 : 1;
  const seconds = Math.round(((input.demoBytes / MB) * msPerMB * coreFactor) / 1000);
  const source = input.measuredMsPerMB
    ? "mediana medida neste ambiente (Benchmarks)"
    : "modelo padrão do laboratório (Edge, 20 threads)";
  if (!input.deviceMemoryGiB)
    return {
      estimatedPeakBrowserBytes: peak,
      estimatedSeconds: seconds,
      estimateSource: source,
      level: "unknown",
      message:
        "O navegador não informa a memória do computador. Pico estimado do navegador: " +
        `${(peak / GiB).toFixed(1)} GiB. Feche abas pesadas antes de começar.`,
    };
  // deviceMemory is a lower bound (Chrome rounds down; older versions cap at 8 GiB).
  const share = peak / (input.deviceMemoryGiB * GiB);
  // The OS, the browser itself and other tabs already use a large part of the RAM.
  const level = share > 0.5 ? "high-risk" : share > 0.25 ? "caution" : "ok";
  const message =
    level === "ok"
      ? "Memória suficiente para este navegador processar a demo."
      : level === "caution"
        ? "A demo usa uma parte grande da memória deste computador: feche outras abas e programas pesados."
        : "Risco alto de travar ou de falta de memória neste computador: prefira o processamento no servidor (motor A).";
  return {
    estimatedPeakBrowserBytes: peak,
    estimatedSeconds: seconds,
    estimateSource: source,
    level,
    message,
  };
}
