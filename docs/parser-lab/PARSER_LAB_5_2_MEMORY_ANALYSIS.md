# CS2 PRO — Parser Lab 5.2 — Análise de memória

**Ambiente:** contêiner Linux, 2 vCPU, 8.023 MiB de RAM, Node 22 + Pyodide 314.0.8, todas as execuções em série.

**Métricas:**
- `maxrss` — maior RSS de um processo filho (`/tmp/l51/timeit.py`);
- `pico` — soma do RSS de todos os processos `node` amostrada a cada 0,5 s;
- por etapa — `STAGES_OUT` do host: `rss`, `heapUsed`, `arrayBuffers`, `external` e heap do Pyodide antes e depois de cada chamada da ponte.

**Ferramentas:** `tools/heapBreakdown.ts` e `tools/retained.ts`, com `--expose-gc` e coleta forçada.

## 1. Onde estava a memória do Lab 5.1 (PROVADO)

Heap retido depois do passe do adaptador (heap + arrayBuffers, GC forçado, `tools/heapBreakdown.ts`):

| Estrutura (5.1) | test60 | ancient329 |
|---|---|---|
| Jogadores presentes por coleta (`presentChunk`) — arrays de strings por coleta | 114 MiB | 365 MiB |
| Timelines (arrays JS de índices + valores encaixotados) | 114 MiB | 365 MiB |
| `presentSingle` | 39 MiB | 192 MiB |
| Timelines de regras | 34 MiB | 110 MiB |
| Granadas (8 arrays JS) | 29 MiB | 92 MiB |
| Eventos | 36 MiB | (parte do total) |
| **Total retido** | **394 MiB** | **1.277 MiB** |

Além disso, a cópia binária do 5.1 fazia frame → texto JSON → `JSON.parse` → GPF1 (`callBinary` chamava `call`), e `call()` relia a própria resposta para achar o campo de erro. Só o frame de granadas de ancient329 tinha 170 MB de JSON.

**Causa do OOM de ancient329 no 5.1:** os 1,28 GiB retidos somados ao Python oficial (heap do Pyodide até 2,5 GiB) e ao lixo do passe ultrapassaram o limite de 8 GiB do contêiner. Foram 2 tentativas, encerradas pelo kernel com ~5,9 GiB.

Nova tentativa do 5.1 no Lab 5.2 (`E51J_anc`): OOM de novo (`Worker exited unexpectedly`, cgroup `oom-kill`). Ressalva: uma ferramenta de heap de ~2 GiB rodava ao mesmo tempo.

## 2. O que o Lab 5.2 mudou e o efeito medido

| Mudança | Arquivo | Efeito |
|---|---|---|
| Conjuntos de jogadores internados (id Int32 por coleta) | `cs2parserBridge.ts` `presentIdOf` | 557 MiB → <2 MiB (ancient) |
| Timelines em typed arrays (Int32 índice, Float64 valor, Uint8 marca; objetos só por referência) | `adapter/columns.ts` | valores idênticos (ver a matriz de equivalência) |
| Granadas colunares (Int32, Float64 + máscara de null, strings internadas) | `columns.ts` | — |
| Frames grandes direto em colunas tipadas e GPF1 sem intermediário | `adapter/columnar.ts` | grenades ancient: sem a string de 170 MB no binário |
| Liberação depois do passe (índice de chaves com decoders do cs2parser, mapa de nomes, leitor, slots, memos) | `Store.releaseAfterPass` | ancient: −116 MiB (índice) e −41 MiB (mapa de nomes) |
| **Total retido depois do passe** | — | **test60: 394 → ~135 MiB; ancient329: 1.277 → 366 MiB** |

## 3. Pico de RSS do processo (rodadas alternadas, mesmo contêiner)

| Demo (bytes) | Lab 4.0 (B) | Lab 5.1 (E JSON) | Lab 5.2 final (E binário) |
|---|---|---|---|
| test60 (60,6 MB) | 2.064 / 1.873 / 1.907 | 2.012 / 2.154 | 1.893 / 2.122 / 1.971 (`g`) |
| cache112 (112,2 MB) | 1.962 / 1.914 / 1.912 | 2.827 / 2.839 | 2.206 / 2.056 / 2.286 (`g`) |
| ancient329 (329,1 MB) | 4.719 | **OOM** | 5.220 / 5.581 (`g`) |
| mirage266 (266,5 MB) | 3.753 | NT | 4.405 / 4.537 (`g`) |
| demo362 (362,2 MB) | 4.055 | NT | 4.563 / 4.588 (`g`) |
| mirage391 (390,8 MB) | 4.812 (completo) / 3.118 (digest) | NT | 5.663 (completo, anterior à liberação) / 3.753 e 4.408 (`g`) em digest |

Valores em MiB (`maxrss`), uma coluna por rodada (o Lab 4.0 tem 3 rodadas nas demos pequenas).

**Leitura:**
- **Até 128 MiB (o que o navegador processa)**, 5.2 em relação ao Lab 4.0, todas as rodadas:
  - test60: média +2,4% (1.995 vs 1.948 MiB), mediana +3,3%;
  - cache112: média +13,1% (2.183 vs 1.929 MiB), mediana +15,2%.
- **No 5.1** cache112 era +46%.
- **Demos grandes:** +11% a +41% (a variação entre rodadas do mesmo código chega a ~650 MiB em mirage391, digest). O OOM do 5.1 está **resolvido** (ancient329 EQUIVALENT com `maxrss` de 5.220 MiB = 5,10 GiB).

## 4. Onde está a diferença que sobra (PROVADO por etapa, `STAGES_OUT`)

| Demo | Momento | B rss / heap JS / arrayBuffers | E (5.2) rss / heap JS / arrayBuffers |
|---|---|---|---|
| cache112 | ponte pronta (antes do Python) | 384 / 122 / 62 | 773 / 245 / 280 |
| cache112 | fim | 1.914 / 95 / 758 | 2.018 / 200 / 803 |
| demo362 | ponte pronta | 388 / 130 / 63 | 1.421 / 347 / 712 |
| demo362 | fim | 4.055 / 95 / 1.866 | 4.563 / 329 / 2.001 |

O heap do Pyodide no fim é **idêntico** entre os motores (cache112 763 MiB, demo362 1.497 MiB). O Python oficial consome o mesmo. A diferença é do lado JS:

1. **O store do adaptador vive até a última chamada** (100–370 MiB conforme a demo). O demoparser2 relê a demo a cada chamada e não guarda estado.
2. **Memória do passe não devolvida ao sistema:** com GC forçado, o retido em ancient é 366 MiB. Mas o RSS na ponte pronta é ~1 GiB acima do B.
   - **Medido** (`tools/idleRss.ts`, cache112): sem GC forçado, nem 10 s de ociosidade devolvem a memória. RSS 491 MiB, arrayBuffers 226 MiB (inclui os bytes da demo ainda não coletados).
   - O Worker entra direto no Python síncrono, então o *memory reducer* do V8 não roda.

## 5. Próximo passo de memória (não implementado; medido o tamanho do ganho)

**Rodar o passe do adaptador num Worker próprio e transferir só o store compacto (typed arrays transferíveis) para o Worker do motor.** Encerrar o Worker do passe devolve toda a memória transitória.

- **Ganho estimado:** a diferença na ponte pronta (cache112 ~390 MiB, demo362 ~1 GiB) menos o store. Isso deixaria o 5.2 a menos de ~5% do B em todas as demos.
- **Por que não foi feito nesta missão:** exige serializar e reidratar o store inteiro (timelines, eventos com snapshots), com toda a matriz de equivalência de novo.
- Na faixa do navegador a diferença é +2% a +13% na média. Ficou como primeira tarefa da próxima rodada de otimização (relatório final §L).

## 6. Memória no navegador

- **Heap do Pyodide no fim (FÍS):**
  - Edge test60: 670 MiB (5.2) e 702 MiB (dp2);
  - Chrome cache112: 762 MiB nos dois.
- `performance.memory` não existe em Workers, então o heap JS do motor no navegador ficou **NOT VERIFIED**.
- Pico do processo do navegador: não medido (exigiria o Gerenciador de Tarefas durante a execução).
