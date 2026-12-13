# CS2 PRO PARSER LAB 2.0 — perfil de memória (2026-12-13)

Regras seguidas:

- cada número traz a sua fonte;
- métricas que se sobrepõem **não** são somadas;
- o heap do Python **não** é a memória total do navegador;
- máquinas diferentes nunca entram na mesma estatística (`environment_id`).

## 1. Fontes de medida

| Lado              | Métrica                                    | Fonte                                                                                                     | O que inclui / exclui                                                                                   |
| ----------------- | ------------------------------------------ | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Motor A (Railway) | `peak_memory_bytes`                        | maior RSS do processo filho do parser oficial (`getrusage` dos filhos e amostragem do grupo de processos) | só o processo do parse; o processo do laboratório (FastAPI) fica de fora                                |
| Motor A           | `labProcessRssAfterBytes`                  | RSS do processo do laboratório depois da execução                                                         | servidor, fila e comparador                                                                             |
| Serviço Railway   | `MEMORY_USAGE_GB`                          | métricas do Railway (amostras de 60 s)                                                                    | o contêiner inteiro; a amostragem esconde picos curtos                                                  |
| Motor B           | `pyodideHeapBytes` / `pythonHeapPeakBytes` | `HEAP8.length` do módulo Pyodide no Worker                                                                | heap linear WebAssembly do Python (só cresce)                                                           |
| Motor B           | `maxWasmInstanceBytes`                     | maior memória linear de uma instância do demoparser2 vista pela ponte                                     | uma instância por vez (`bounded`)                                                                       |
| Motor B           | `peak_memory_bytes` (estimativa)           | heap do Python + maior instância WASM                                                                     | **não** inclui o JS do Worker, o JS da página, o processo GPU, o browser process nem o código compilado |
| Motor B           | `mainThreadJsHeap{Before,Peak,After}Bytes` | `performance.memory.usedJSHeapSize` da página, amostrado a cada 1 s                                       | só o heap JS da thread principal; não é padronizado e é arredondado                                     |
| Motor B           | `workerJsHeapPeakBytes`                    | `performance.memory` dentro do Worker                                                                     | **indisponível** (null) no Chrome e no Edge: a API não existe em Workers                                |
| Navegador inteiro | memória do grupo no Gerenciador de Tarefas | capturas enviadas pelo usuário (o agente não consegue ler o Gerenciador, que roda elevado)                | todos os processos do navegador (todas as abas do usuário, extensões, GPU); valor instantâneo, não pico |
| Navegador inteiro | `measureUserAgentSpecificMemory`           | —                                                                                                         | **indisponível**: exige `crossOriginIsolated`                                                           |

## 2. Motor A no Railway (2 vCPU / 4 GB, `environment_id` `3cf469d24e95`)

| Demo                     | Execuções               | Tempo (s) mín / mediana / máx | Pico do filho (MB) mín / mediana / máx | CPU (s) mín / mediana / máx     |
| ------------------------ | ----------------------- | ----------------------------- | -------------------------------------- | ------------------------------- |
| test60 (60.601.900 B)    | 11                      | 37,1 / 39,1 / 43,1            | 1.009 / 1.036 / 1.057                  | 44,9 / 46,4 / 52,8              |
| cache112 (112.183.291 B) | 4 (Edge ×3 e Chrome ×1) | 54,2 / 58,1 / 59,3            | 1.364 / 1.377 / 1.391                  | ver `PERFORMANCE_BENCHMARKS.md` |

Serviço (Railway, últimas 2 h às 10:50): memória máx. 1,33 GB, CPU máx. 1,34 vCPU, disco máx. 0,20 GB.
Depois de cada execução, o processo do parse termina e a memória do contêiner volta ao repouso
(~0,3–0,56 GB nas amostras). Na suspensão o contêiner para e a memória vai a 0.

## 3. Motor B no navegador

### Edge 159 (`4360ef03cf43`)

| Demo     | Execuções | Heap Python (MB)           | Maior instância WASM (MB) | Pico estimado (MB) | Heap JS da página, pico (MB) |
| -------- | --------- | -------------------------- | ------------------------- | ------------------ | ---------------------------- |
| test60   | 14        | 701–785 (736 em 10 das 14) | 208–219                   | 914–1.002          | ~60–64                       |
| cache112 | 3         | 799,3                      | 244–247                   | 1.043–1.047        | —                            |

### Chrome 158 (`388ce7af834f`)

| Demo   | Execuções | Heap Python (MB) | Maior instância WASM (MB) | Pico estimado (MB) | Heap JS da página, pico (MB) |
| ------ | --------- | ---------------- | ------------------------- | ------------------ | ---------------------------- |
| test60 | 5         | 736,5–736,6      | 208–218                   | 945–955            | 18–79                        |

Igual nos dois navegadores, que usam o mesmo motor Chromium: a mesma demo produz o mesmo heap do
Python e a mesma instância WASM. A memória **não cresce** de uma rodada para a seguinte. O Worker
é encerrado ao fim de cada execução, de cancelamento ou de erro.

### Navegador inteiro (Gerenciador de Tarefas, capturas do usuário)

| Momento                                             | Chrome (24 processos) | Edge (15 processos) | Windows (memória total em uso) |
| --------------------------------------------------- | --------------------- | ------------------- | ------------------------------ |
| 10:58, Edge processando cache112 (B), Chrome ocioso | 1.322,0 MB            | **1.632,7 MB**      | 84%                            |
| 11:03, ambos ociosos (série do Edge concluída)      | 1.205,6 MB            | 196,4 MB            | 76%                            |

Leitura: com o Edge parado, o grupo dele tem 196 MB. Durante o motor B da demo de 112 MB ficou em
1.633 MB, ou seja, ~1,44 GB a mais, um número instantâneo e não um pico. Isso é coerente com o pico
estimado de ~1,04 GB mais o JS e o código compilado, que a estimativa não inclui. O grupo do Chrome
inclui as outras abas do usuário e não isola o laboratório.

Nas duas capturas, os dois navegadores aparecem com o **modo de eficiência** (folha verde) ligado.

## 4. Máquinas de 8 GB (fase 4)

**NOT TESTED.** A máquina disponível relata `deviceMemory` = 16. Pela captura, ~12–13 GB estavam em
uso, o que bate com 16 GB. Nenhum limite artificial foi simulado.

Procedimento reproduzível para quem tiver uma máquina de 8 GB:

1. Abrir o laboratório só com a aba dele.
2. Rodar o motor B com a demo pública e depois com cache112, 3 rodadas cada.
3. Durante cada rodada, ler no Gerenciador de Tarefas o grupo do navegador e a memória total.
4. Registrar no Benchmarks: o `environment_id` vai trazer `deviceMemoryGiB` = 8.

Hipótese, não verificada: com ~1,5 GB a mais por execução da demo de 112 MB, uma máquina de 8 GB
com uso normal (navegador e sistema em ~5–6 GB) deve concluir, mas perto do limite. Com várias abas
pesadas abertas, a paginação pode tornar a execução bem mais lenta.
