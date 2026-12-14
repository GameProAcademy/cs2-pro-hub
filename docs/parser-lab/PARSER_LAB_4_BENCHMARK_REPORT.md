# CS2 PRO PARSER LAB 4.0 — fase 8: benchmarks

Regras seguidas: mesma demo e mesmos bytes (SHA-256 conferido pelo runner), limite de 128 MiB
intacto (test60 tem 60.601.900 bytes; cache112 107 MiB), sem truncar, modos alternados rodada a
rodada, ≥ 5 rodadas medidas por modo (exceto onde dito). O primeiro processo de cada série serve
de aquecimento do cache de disco; não há JIT compartilhado entre rodadas (cada rodada é um
processo / perfil de navegador novo).

Máquina: contêiner Linux do agente, **2 vCPU / 8 GiB, VM de nuvem** (não é máquina física).
Logs brutos: `/tmp/l4/*.log` e `/tmp/l4/chrome/*.json` (fora do repositório; demo privada nunca
sai da máquina).

## 1. Chrome headless (Google Chrome do contêiner, página de laboratório `official-lab4`)

Série `chv5_*` (cópias v5 + prefetch 1 Worker + pré-import × base), 5 + 5 rodadas alternadas:

| Medida                    | Base: mediana (média, mín.–máx., DP) | Lab 4.0: mediana (média, mín.–máx., DP) | Ganho (mediana) |
| ------------------------- | ------------------------------------ | --------------------------------------- | --------------- |
| tempo total do Worker     | 44,10 s (43,82; 42,49–45,23; 1,09)   | **26,25 s** (26,44; 25,27–27,72; 0,89)  | **−40,5 %**     |
| RUN                       | 38,16 s (37,87; 36,25–39,35; 1,17)   | 18,68 s (18,74; 17,21–19,99; 1,03)      | −51,0 % (*)     |
| pico do navegador inteiro | 2.350 MiB (2.348; 2.312–2.372; 22)   | 2.125 MiB (1.968; 1.709–2.141; 229)     | −9,6 %          |
| pico do renderer          | 1.711 MiB                            | 1.484 MiB                               | −13,2 %         |
| espera pelo prefetch      | —                                    | 0 ms nas 5 rodadas                      | —               |

(*) O RUN do Lab 4.0 não é comparável sozinho: a instalação das cópias e o pré-import passam
para PACKAGES e as chamadas adiantadas rodam durante o carregamento. A medida justa é o
**tempo total (−40,5 %)**.

Série anterior `chab_*` (cópias **v3** + prefetch, antes da correção de memória): total
47,65 → 28,62 s (−39,9 %), pico total 2.032 → 1.979 MiB (−2,6 %).

## 2. Pyodide no Node (mesmo runtime, sem navegador; `pyo_ab6.log`, 5 rodadas por modo)

| Modo                 | run mediana           | DP   | wall mediana         | WASM    | heap Python         | RSS               |
| -------------------- | --------------------- | ---- | -------------------- | ------- | ------------------- | ----------------- |
| base                 | 34,85 s               | 0,49 | 41,4 s               | 10,16 s | 703,4 MiB           | 1.281 MiB         |
| cópias v5            | 20,66 s (−40,7 %)     | 0,73 | 27,4 s (−33,8 %)     | 10,10 s | 322,4 MiB (−54,2 %) | 982 MiB (−23,3 %) |
| cópias v5 + prefetch | **16,44 s (−52,8 %)** | 0,50 | **25,6 s (−38,2 %)** | 5,70 s  | 322,4 MiB           | 968 MiB (−24,5 %) |

Séries anteriores (mesma metodologia) e o que cada uma isolou:

| Série         | Isolou                           | Resultado                                                    |
| ------------- | -------------------------------- | ------------------------------------------------------------ |
| `pyo_ab.log`  | cópias v1                        | run −31,8 % (comparação injusta: ver Python §4)              |
| `pyo_ab3.log` | cópias v3, ambos pré-importados  | run −39,9 %                                                  |
| `pyo_ab4.log` | prefetch isolado (base e cópias) | base: run −12 %, wall −3,9 %; cópias: run −23 %, wall −7,7 % |
| `pyo_ab5.log` | v3 × v4 (E-MEM-1)                | sem diferença de tempo; heap instável nos dois               |
| `pyo_ab6.log` | v5 (E-MEM-2)                     | tabela acima                                                 |

## 3. cache112 (privada, 1 rodada por modo, com saída completa — mais lento que o normal)

| Modo                 | run            | WASM   | RSS pico         |
| -------------------- | -------------- | ------ | ---------------- |
| base                 | 69,3 s         | 20,5 s | 2.038 MB         |
| cópias v5 + prefetch | 43,0 s (−38 %) | 7,7 s  | 1.590 MB (−22 %) |

Uma rodada só: indicativo, não estatístico (a demo é privada e não vai para a CI).

## 4. CPython nativo (referência; ruído alto no contêiner)

test60, 3 rodadas: parse 34,5/40,0/30,1 s → 23,3/28,0/23,1 s (~−28 %). cache112: 46,9 → 40,6 s.

## 5. Critério da missão (fase 13)

| Meta                           | Lab 4.0 (Chrome headless)                                  | Situação                                                                                                      |
| ------------------------------ | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| tempo −15 % (avançada −25 %)   | −40,5 % no total                                           | **passa a avançada**                                                                                          |
| memória −15 % (avançada −25 %) | navegador −9,6 %; processo Node −24,5 %; heap Python −54 % | passa no heap e no processo Node; no navegador inteiro (que inclui o runtime do Chrome) **não chega a −15 %** |
| sem divergência                | 0 diferenças                                               | passa                                                                                                         |

## 6. Matriz de CI (resumo; detalhes em `PARSER_LAB_4_ENVIRONMENT_MATRIX.md`)

Tempo de parede na página, base → Lab 4.0: Linux Chromium 4 CPU −27,7 %, 2 CPU/4G −23,4 %,
Firefox −32,9 %, WebKit −28,6 %; macOS Chrome −46,8 %; Windows Chrome −27,6 %. Pico do
navegador no Linux −9,7 % a −15,1 %. 84/84 execuções com fingerprint igual ao motor A.
