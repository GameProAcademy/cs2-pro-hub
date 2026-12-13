// CS2 PRO PARSER LAB 4.0 — fase 10: Adaptive Memory Engine (protótipo de laboratório, nunca
// no app oficial). Escolhe um perfil de execução do motor B a partir do que o navegador informa
// e do tamanho da demo. NÃO muda resultados: todos os perfis executam o mesmo código oficial e
// as mesmas cópias aceleradas já provadas equivalentes; só mudam o paralelismo e a ordem do
// trabalho (prefetch, Workers, política de instância).
//
// Limitações das APIs (documentadas em PARSER_LAB_4_MEMORY_REPORT.md):
// - navigator.deviceMemory só existe em Chromium, é arredondado para baixo e limitado a 8 GiB;
// - navigator.hardwareConcurrency pode ser reduzido por privacidade;
// - performance.memory é não padronizado e só mede o heap JS da página (não WASM, não Workers);
// - performance.measureUserAgentSpecificMemory() exige isolamento de origem cruzada (COOP+COEP),
//   que a página do laboratório não tem.
// Por isso o motor é CONSERVADOR quando falta informação: sem dados → perfil Conservador.
import { estimatePeakBrowserBytes } from "./capacity";

export type AdaptiveProfile = "conservador" | "normal" | "avancado";

export interface AdaptiveInput {
  demoBytes: number;
  deviceMemoryGiB: number | null;
  cores: number | null;
  /** O usuário pode forçar um perfil; "auto" deixa o motor escolher. */
  requested?: AdaptiveProfile | "auto";
}

export interface AdaptivePlan {
  profile: AdaptiveProfile;
  reason: string;
  /** Opções do motor B (as mesmas da página do laboratório). */
  options: {
    instancePolicy: "fresh" | "bounded";
    labAccel: boolean;
    labPrefetch: boolean;
    labPrefetchWorkers: number;
    labPreimport: boolean;
  };
  /** Memória extra estimada do prefetch durante o carregamento do Pyodide (bytes). */
  prefetchExtraBytes: number;
}

const GiB = 1024 ** 3;
const MiB = 1024 ** 2;
/**
 * Medido (Lab 4.0, test60, Node): cada Worker de prefetch tem uma instância demoparser2 de até
 * ~203 MiB (parseGrenadesFrame) enquanto roda; ele é encerrado ANTES do pico do Python.
 */
const PREFETCH_WORKER_BYTES = 210 * MiB;

export function planAdaptive(input: AdaptiveInput): AdaptivePlan {
  const peak = estimatePeakBrowserBytes(input.demoBytes);
  const mem = input.deviceMemoryGiB;
  const cores = input.cores;
  const make = (profile: AdaptiveProfile, reason: string): AdaptivePlan => {
    const workers =
      profile === "avancado"
        ? Math.max(1, Math.min(3, (cores ?? 2) - 2))
        : profile === "normal"
          ? 1
          : 0;
    return {
      profile,
      reason,
      options: {
        // "fresh" descarta a instância WASM depois de cada chamada (menos memória, um pouco
        // mais lento); "bounded" é o padrão medido desde o Lab 2.0.
        instancePolicy: profile === "conservador" ? "fresh" : "bounded",
        labAccel: true, // neutro em memória após E-MEM-1; ver relatório
        labPrefetch: workers > 0,
        labPrefetchWorkers: Math.max(1, workers),
        labPreimport: profile !== "conservador",
      },
      prefetchExtraBytes: workers * PREFETCH_WORKER_BYTES,
    };
  };
  if (input.requested && input.requested !== "auto")
    return make(input.requested, "perfil escolhido manualmente");
  if (!mem || !cores)
    return make("conservador", "o navegador não informa memória e/ou núcleos: perfil seguro");
  const share = peak / (mem * GiB);
  if (share > 0.5 || cores < 2)
    return make("conservador", `pico estimado ${(share * 100).toFixed(0)}% da memória informada`);
  if (share <= 0.25 && cores >= 6)
    return make(
      "avancado",
      `pico estimado ${(share * 100).toFixed(0)}% da memória; ${cores} núcleos`,
    );
  return make("normal", `pico estimado ${(share * 100).toFixed(0)}% da memória; ${cores} núcleos`);
}
