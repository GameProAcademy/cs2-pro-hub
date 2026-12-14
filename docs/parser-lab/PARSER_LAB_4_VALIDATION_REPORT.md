# CS2 PRO BROWSER PARSER LAB 4.0 — validação final e decisão de encerramento

Data: 2026-12-14. Código auditado: `lab/parser-lab-4-0` @ **`16d55fa7088def6a11b50e364b57c62d5c88e08c`**
(PR #634, Draft). Este relatório **não** altera nenhum código; só registra a validação.

> **O Browser Parser é experimental e não substitui o parser oficial Railway.** Nada aqui é
> validação de produção, compatibilidade universal ou desempenho garantido.

Legenda de evidência usada em todas as tabelas:
**CI** = GitHub Actions (VM) · **CT** = contêiner do agente (Linux, 2 vCPU, 7,8 GiB, VM de nuvem) ·
**PW** = Playwright · **CH** = Google Chrome 158 headless no CT · **NODE** = Pyodide no Node (sem
navegador) · **FÍS** = computador físico · **RW** = Railway · **NT** = não testado · **BLQ** = bloqueado.

Identidade do código medido (todas as medições novas usam exatamente estes arquivos):

| Item                                                        | SHA-256                                                                                |
| ----------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `lab/parser-lab/accel/cs2pro_lab_accel.py`                  | `b5829cf5b4d2f6a0…` (o mesmo valor que o navegador reporta em `lab.accelSha256`)       |
| plano de prefetch (`LAB_PREFETCH_PLAN`)                     | `a96fb07f7a4c5871` (reportado em `lab.prefetchPlanSha256`)                             |
| `browserOfficial.prefetch.ts` / `browserOfficial.worker.ts` | `1a2af4a1…` / `f04d711d…`                                                              |
| módulos oficiais (10 arquivos)                              | todos iguais aos pinos de `browserOfficial.constants.ts` (conferido arquivo a arquivo) |
| demo test60 (pública)                                       | `84a1a4191302bdd2a3bbb5a727842093744b1fb1a228aeec630369e44b622cb2` (60.601.900 B)      |
| demo cache112 (privada, só local)                           | `985f5b78847003737acbc3d732edecc5a46056c74c360a743ef71d387d51daa5`                     |

## A. Resumo executivo

- **Implementação:** as 3 otimizações e as 12 correções da revisão existem no código e cada
  correção tem um teste que **falha** quando a correção é desfeita (testes de mutação, §C.6).
- **Equivalência:** total nos campos cobertos. test60 e cache112: a saída inteira do motor B com
  Lab 4.0 é **byte a byte igual** à do código oficial no CPython (mesmo digest), 9,7 M e 11,8 M folhas
  sem diferença; motor A (serviço clone) × motor B Lab 4.0 no laboratório local: **EQUIVALENT
  com a cadeia de contrato (CANONICAL + métricas) EQUAL**; CI: 84/84 + 84/84 fingerprints = motor A.
- **Ganho reproduzido no SHA atual:** Chrome headless **−38,0 %** no tempo total (45,4 → 28,2 s),
  Node −38,4 %, heap Python 703 → 322 MiB. Na CI o ganho medido agora é **−14 % a −34 %**, menor que
  o reportado antes (−23 % a −47 %, outro commit) — ver §E.
- **Resiliência:** prefetch com erro, com corte de rede e com _timeout_ não impedem o processamento;
  limite de 128 MiB funciona; sem vazamento em 5 execuções seguidas.
- **Pendente (depende do usuário):** computador físico (4/8/16 GB), Edge e Chrome reais, aba em
  segundo plano com o Lab 4.0, Safari real.
- **Decisão: LAB 4.0 PARCIALMENTE CONCLUÍDO — PENDÊNCIAS IDENTIFICADAS** (§J).

## B. Auditoria GitHub e isolamento

| Verificação                                 | Resultado          | Evidência                                                                                                                                                                                                                                                                                                                         |
| ------------------------------------------- | ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PR isolado                                  | **PASS**           | #634 aberto, **Draft**, `mergeable_state: clean`, base `lab/parser-lab-3-0`, head `16d55fa7`, 4 commits (`971dc5b4`, `a7bd5b39`, `fcecddfb`, `16d55fa7`), 35 arquivos (+3.320/−8), nenhum removido                                                                                                                                |
| Produção intacta (código)                   | **PASS**           | `git diff lab/parser-lab-3-0..16d55fa7` não toca `services/`, `supabase/`, `src/integrations`, `src/pages`, `src/components`, `src/hooks` nem extensão; arquivos só em `lab/`, `docs/parser-lab/`, `scripts/browser-official/lab`, `src/lib/browser-official` (POC não importado pelo app) e `.github/workflows/parser-lab-4.yml` |
| Parser oficial intacto                      | **PASS**           | `git diff origin/main..16d55fa7 -- services/cs2-demo-parser` vazio; SHA-256 dos 10 módulos = pinos                                                                                                                                                                                                                                |
| Bridge, shim Python e constantes do motor B | **PASS**           | sem diferença em relação ao Lab 3.0                                                                                                                                                                                                                                                                                               |
| Caminho acidental para o app                | **PASS**           | nenhum arquivo fora de `src/lib/browser-official` importa o serviço; o serviço recusa `import.meta.env.PROD`; `verify-browser-parser-build.mjs` proíbe os nomes do Lab 4.0 no build do produto                                                                                                                                    |
| Banco de produção intacto                   | **NOT VERIFIED**   | nenhuma credencial ou conexão de banco foi usada nesta missão; não há como provar o estado do banco gerenciado pelo Lovable Cloud a partir daqui                                                                                                                                                                                  |
| Railway de produção intacto                 | **PASS** (leitura) | projeto `aa2176ec…`: último deployment continua `c372485e` (commit `4f7466e`, 2026-11-25), SUCCESS                                                                                                                                                                                                                                |
| Railway do laboratório                      | PASS               | `parser-lab` em `16d55fa` (deployment `596aef53`, SLEEPING); fatura US$ 5,00 (uso US$ 2,39), sem serviço novo                                                                                                                                                                                                                     |
| PR continua Draft                           | **PASS**           | `draft: true`                                                                                                                                                                                                                                                                                                                     |

CI no SHA atual:

| Run                                                      | Evento              | Resultado                                                                                      |
| -------------------------------------------------------- | ------------------- | ---------------------------------------------------------------------------------------------- |
| `49182129678` (reportado antes)                          | push                | **success** nos 5 jobs (unit, Linux, Windows, macOS, fingerprints)                             |
| `49194093195` (disparado nesta missão)                   | `workflow_dispatch` | **success** nos 5 jobs — prova que o `workflow_dispatch` funciona para a branch do laboratório |
| `49182136862` Parser Lab / `49182136950` WASM provenance | pull_request        | success                                                                                        |
| `49175743908` (commit anterior)                          | push                | falhou só no passo de vitest (`npm ci`); corrigido em `16d55fa7`                               |

Auditoria do workflow `parser-lab-4.yml`:

| Item                                                                                                            | Resultado                                                  |
| --------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| push só em `lab/parser-lab-4-0`, _paths_ `lab/parser-lab/**`, `src/lib/browser-official/**`, o próprio workflow | PASS                                                       |
| `workflow_dispatch`                                                                                             | PASS (run `49194093195`)                                   |
| `permissions: contents: read`; sem `secrets.*` (o `LAB_TOKEN` é um valor fixo só do runner)                     | PASS                                                       |
| actions fixadas por SHA; pacotes npm/pip com versão exata; `bun install --frozen-lockfile`                      | PASS                                                       |
| `bun-version: latest`                                                                                           | PARTIAL — não fixado (mesmo padrão de `quality-gates.yml`) |
| demo pública com SHA-256 conferido nos 3 SO; nenhuma demo privada                                               | PASS                                                       |
| jobs Linux / Windows / macOS, propriedade, fingerprints, resumo                                                 | PASS                                                       |
| não roda em `main`; isolado do pipeline oficial                                                                 | PASS                                                       |

## C. Auditoria técnica

### C.1 Seis funções aceleradas (9 nomes trocados em memória)

`install()` troca `field_coverage`, `_records` (parser e raw_evidence), `mapping_inventory`,
`deterministic_digest` e `_parse_round_state_transitions`, além dos nomes importados
diretamente em outros módulos (`parser.field_coverage`, `parser.mapping_inventory`,
`raw_evidence.deterministic_digest`). Nenhum arquivo oficial é escrito.

| Verificação                                                                | Resultado                  | Evidência                                                                                                                                                                                                                                                           |
| -------------------------------------------------------------------------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| argumentos, retornos, tipos, ordem, nulos, arredondamento, entradas vazias | PASS                       | testes de propriedade: CPython 3.000 iterações (75 s), Pyodide 1.000 iterações (35 s), CI 1.500 — todos `ok`; comparam valor **e tipo** e ordem de chaves e, quando há exceção, tipo e mensagem                                                                     |
| contaminação entre execuções                                               | PASS                       | `install()` é idempotente e `uninstall()` restaura os 9 objetos originais (teste não-vazio); no navegador cada execução é um Worker novo, descartado no fim                                                                                                         |
| risco com novas versões                                                    | **risco real, controlado** | as cópias dependem de detalhes do pandas (`_values`, `_ndarray`, `maybe_box_native`) e do código oficial pinado. Qualquer mudança nos módulos oficiais muda os pinos e bloqueia o runner; mudança do pandas do Pyodide exige rodar de novo os testes de propriedade |

### C.2 Prefetch Worker

| Verificação                                         | Resultado | Evidência                                                                                                                                |
| --------------------------------------------------- | --------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| 7 chamadas, argumentos constantes do código oficial | PASS      | plano gravado dos argumentos exatos; teste fixa os métodos; 7/7 acertos em todas as execuções normais (CH e NODE)                        |
| roda em paralelo ao carregamento                    | PASS      | CH: espera 0 ms em 5/5; o Worker termina durante ASSETS/PYODIDE/PACKAGES                                                                 |
| reuso correto / sem duplicação                      | PASS      | cada resultado é usado **uma vez** (mutação "não apagar do cache" → teste falha); argumento diferente nunca é servido                    |
| cache limitado                                      | PASS      | no máximo 7 entradas por execução, destruídas com o Worker; não há cache entre execuções                                                 |
| orçamento de memória respeitado no acerto           | PASS      | §C.6 I1 (teste real no navegador)                                                                                                        |
| erros no prefetch                                   | PASS      | erro do bridge nunca é guardado; Worker com falha → `failed:true`, tudo ao vivo (CH, rede cortada só para o prefetch: `done`, 0 acertos) |
| _timeout_                                           | PASS      | CH: busca do WASM do prefetch segurada 90 s → o motor esperou **60.000 ms** e seguiu ao vivo, resultado `done`                           |
| corrida entre Workers                               | PASS      | cada Worker só envia mensagens; o motor só lê o cache depois de `await`; resultado atrasado em espera `none` só muda estatística         |
| interrupção                                         | PASS      | cancelar aos 3 s (prefetch rodando) e aos 25 s → `CLIENT_CANCELLED` e a execução seguinte funciona                                       |

Ressalva registrada: o limite de 60 s é seguro, mas **caro** — se o Worker de prefetch travar,
o usuário espera até 60 s a mais (medido). Recomendação em §K.

### C.3 SHA-256 em lotes

| Verificação                                | Resultado   | Evidência                                                                                                       |
| ------------------------------------------ | ----------- | --------------------------------------------------------------------------------------------------------------- |
| mesmos bytes que o oficial                 | PASS        | o JSON de uma lista é `"[" + ",".join(itens) + "]"`; a cópia usa o mesmo codificador e os mesmos parâmetros     |
| ordem, perda, duplicação, limites          | PASS        | testes com lotes de 1, 2, 5 e 4.096; mutações "sem vírgula entre lotes" e "último lote perdido" → testes falham |
| vazio / não-lista / pequenas               | PASS        | vão para a função oficial                                                                                       |
| valores especiais                          | PASS        | NaN, ±inf, −0.0, `bool`, `int` gigante, unicode, aninhamento; referência circular → mesmo `ValueError`          |
| diferença conhecida                        | documentada | surrogate inválido: mesmo `UnicodeEncodeError`, posição na mensagem difere; o runner só reporta o tipo          |
| comparação com a referência em dados reais | PASS        | `forensic_contract_v2` idêntico ao do CPython em test60 e cache112                                              |

### C.4 Memória e ciclo de vida

Heap Python 703 → 322 MiB (5/5 rodadas idênticas, NODE). Workers: o motor é descartado no fim
de cada execução (`finally`), o prefetch é encerrado antes do RUN; 5 execuções seguidas na mesma
página: RSS do Chrome **793 MiB antes, 901/906/894/907/900 MiB depois de cada uma** — sem
crescimento cumulativo (CH). `page.workers()` = 0 depois de cada execução.

### C.5 Concorrência (1 × 2 Workers de prefetch)

| Ambiente        | 1 Worker                               | 2 Workers                   | Conclusão                        |
| --------------- | -------------------------------------- | --------------------------- | -------------------------------- |
| NODE, 5 rodadas | parede 27,80 s (DP 0,87); espera 2,1 s | 26,80 s (DP 0,96); espera 0 | −3,6 %, dentro de ~1 DP          |
| CH, 5 rodadas   | total 28,18 s (DP 1,11)                | 29,70 s (DP 0,78)           | **mais lento** (+5 %) com 2 vCPU |

Sem ganho mensurável em 2 vCPU. **Manter 1 Worker** (padrão). O número de Workers nunca aumenta
sozinho: só o perfil "Avançado" (≥ 8 núcleos e `deviceMemory` = 8) pede mais, e ele não foi
medido em máquina com núcleos livres (NT).

### C.6 Correções da revisão — teste de cada uma

"Mutação" = desfazer a correção numa cópia temporária e confirmar que o teste falha (depois o
arquivo foi restaurado; `git status` limpo).

| ID  | Código                                                                 | Teste                           | Mutação detectada?                                                                                                         | Teste real adicional                                                                                                                                                                                                                                                               |
| --- | ---------------------------------------------------------------------- | ------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| I1  | `withPrefetch` checa heap antes e heap + memória da instância depois   | vitest "under a memory budget…" | **sim** (2 mutações)                                                                                                       | **CH, orçamento 450 MiB**: base sem prefetch → `CLIENT_PARSE_FAILED`; Lab 4.0 corrigido → `CLIENT_PARSE_FAILED` (igual); **build com a correção desfeita → `CLIENT_WASM_MEMORY_FAILURE` (diferente)**. 400 MiB e 500 MiB: os três iguais; 600 MiB: concluído, 7 acertos, 0 recusas |
| I2  | SHA-256 das cópias e do plano no agrupamento                           | pytest de grupos                | —                                                                                                                          | o navegador reporta `accelSha256 = b5829cf5b4d2f6a0`, igual ao SHA do arquivo                                                                                                                                                                                                      |
| I3  | documentos                                                             | conferência abaixo (§K)         | —                                                                                                                          | 2 afirmações ainda desatualizadas (§E, §K)                                                                                                                                                                                                                                         |
| M1  | `field_coverage` volta ao oficial se decodificar ticks falhar          | casos fixos                     | **sim**; a guarda "lista vazia → `[]`" **não** é detectada porque o _fallback_ já cobre o caso (redundante, não é defeito) | —                                                                                                                                                                                                                                                                                  |
| M2  | só chaves `str` deduplicadas                                           | casos fixos                     | **sim**                                                                                                                    | —                                                                                                                                                                                                                                                                                  |
| M3  | `iterrows` quando o tipo comum não é `object` ou há rótulos duplicados | 2⁵³ e rótulo duplicado          | **sim**                                                                                                                    | _frames_ reais (com `name`) seguem o caminho rápido                                                                                                                                                                                                                                |
| M4  | `install()` idempotente                                                | asserts                         | **sim**                                                                                                                    | —                                                                                                                                                                                                                                                                                  |
| M5  | perfil Avançado alcançável                                             | vitest                          | —                                                                                                                          | NT em máquina real com ≥ 8 núcleos                                                                                                                                                                                                                                                 |
| M6  | registro de acerto completo                                            | vitest                          | **sim**                                                                                                                    | efeito colateral: a coluna "max WASM MiB" da matriz de CI agora inclui a instância do prefetch (203 MiB) — não é regressão, é a memória real do Worker de prefetch durante o carregamento                                                                                          |
| M7  | cancelamento por encerrar o Worker                                     | —                               | —                                                                                                                          | CH: cancelar aos 3 s e 25 s → `CLIENT_CANCELLED`, reprocessamento OK                                                                                                                                                                                                               |
| S1  | espera limitada a 60 s                                                 | —                               | —                                                                                                                          | CH: espera medida 60.000 ms                                                                                                                                                                                                                                                        |
| S2  | vieses do harness Node                                                 | documentado                     | —                                                                                                                          | números de referência são os do navegador                                                                                                                                                                                                                                          |
| S3  | perfil "auto" na CI usa valores do host                                | documentado na matriz           | —                                                                                                                          | —                                                                                                                                                                                                                                                                                  |

Outras mutações também detectadas: `int` gigante, _chunk_ de `_records` com uma linha a menos,
erro do bridge guardado no cache, nome do evento ausente no registro.

## D. Equivalência

| Comparação                                             | Ambiente                                                     | Resultado                                                                                                                                                                                                                                                                                |
| ------------------------------------------------------ | ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| test60: código oficial no CPython × motor B Lab 4.0    | NODE                                                         | **digest da saída inteira idêntico** (`e6c11510352e`); comparador leaf a leaf: 9.697.112 folhas, 0 semânticas, **0 de ambiente**                                                                                                                                                         |
| cache112: código oficial no CPython × motor B Lab 4.0  | NODE                                                         | **digest idêntico** (`57932bd5b728`); 11.846.974 folhas, 0 / 0                                                                                                                                                                                                                           |
| motor B base × motor B Lab 4.0 (test60, cache112)      | NODE                                                         | só `timings_ms` difere                                                                                                                                                                                                                                                                   |
| motor A (serviço clone) × motor B Lab 4.0, 3 execuções | CH + servidor do laboratório local (mesma imagem do Railway) | **EQUIVALENT**; diferenças: gameplay 0, ambiente 13 (caminhos/catálogo do runtime), identidade 6; **cadeia de contrato EQUAL**: CANONICAL eventos 2.050 = 2.050, rounds 10 = 10, 10 jogadores com métricas, 0 diferenças de métricas, integridade igual (10 rounds válidos, 0 excluídos) |
| CI, 2 runs no SHA atual                                | CI                                                           | 84/84 + 84/84 fingerprints iguais ao motor A                                                                                                                                                                                                                                             |

Contagens (iguais nos dois lados em todas as comparações acima):

| Campo                                                   | test60                | cache112              |
| ------------------------------------------------------- | --------------------- | --------------------- |
| jogadores (HOT)                                         | 10                    | **0** (ver nota)      |
| rounds                                                  | 10                    | 11                    |
| kills (`player_death`)                                  | 62                    | 83                    |
| dano (`player_hurt`)                                    | 258                   | 258                   |
| tiros (`weapon_fire`)                                   | 1.482                 | 1.634                 |
| HE / flash / smoke / molotov (`inferno_startburn`)      | 34 / 48 / 40 / 25     | 18 / 25 / 13 / 22     |
| `player_blind` / smoke expirada / fogo expirado / decoy | 72 / 37 / 25 / 0      | 30 / 13 / 22 / 1      |
| armas distintas                                         | 27                    | 27                    |
| objetivos                                               | 38                    | 22                    |
| posições / mira / economia (amostras)                   | 4.096 / 4.096 / 4.096 | 4.096 / 4.096 / 4.096 |
| eventos (parse)                                         | 2.752                 | 3.199                 |
| amostras de granada (RAW)                               | 517.048               | 651.012               |
| linhas de eventos RAW (`raw_events`)                    | 9.278                 | 10.609                |

Nota: cache112 tem 0 jogadores no HOT **também no código oficial** — é comportamento do parser
oficial para essa demo, fora do escopo do laboratório; equivalência não é prova de correção do
oficial.

Limitações: `timings_ms` não é comparável (tempo); a ordem e o tipo de todos os outros campos
foram comparados. Precisão numérica: igualdade exata de _floats_ (não há tolerância).

## E. Benchmarks reproduzidos no SHA atual

Mesmos bytes (SHA conferido), código identificado acima, rodada 0 = aquecimento (excluída),
5 rodadas medidas por modo, modos alternados.

**Chrome 158 headless (CH, contêiner 2 vCPU)** — página `official-lab`:

| Modo                                     | Aquecimento | Total: mediana (média; mín.–máx.; DP)  | RUN     | Pico navegador     | Pico renderer |
| ---------------------------------------- | ----------- | -------------------------------------- | ------- | ------------------ | ------------- |
| base                                     | 45,09 s     | **45,44 s** (45,47; 43,97–47,26; 1,25) | 39,52 s | 2.344 MiB (DP 147) | 1.703 MiB     |
| Lab 4.0 (cópias + prefetch + pré-import) | 26,00 s     | **28,18 s** (28,14; 26,90–29,25; 1,11) | 19,95 s | 2.141 MiB (DP 224) | 1.499 MiB     |
| ganho                                    | —           | **−38,0 %**                            | −49,5 % | −8,7 %             | −12,0 %       |

**Pyodide/Node (NODE)**: parede 45,10 → 29,70 s (só cópias, −34,1 %) → 27,80 s (cópias + prefetch,
**−38,4 %**); RSS 1.267 → 999 MiB (−21,1 %); heap Python 703,4 → 322,4 MiB (**−54,2 %**).

**Motor A (serviço clone, mesmo contêiner, sozinho)**: 54,2 s de parede (mediana de 3), 958 MiB,
~65 s de CPU. Na interface do laboratório (que inclui SHA da demo, envio do resultado e
fingerprint) o motor B leva 72,7 s (base) e 54,9 s (Lab 4.0) — mesma ordem de grandeza do motor A.

**CI (VMs), 2 runs no SHA atual, tempo de parede na página do laboratório:**

| Ambiente                         | push `49182129678`      | dispatch `49194093195`  |
| -------------------------------- | ----------------------- | ----------------------- |
| Linux Chromium 4 CPU             | 58,0 → 44,3 s (−23,6 %) | 50,3 → 39,8 s (−20,9 %) |
| Linux Chromium 2 CPU / cgroup 4G | 60,7 → 48,6 s (−19,9 %) | 51,5 → 43,7 s (−15,1 %) |
| Linux Firefox 4 CPU              | 74,4 → 51,6 s (−30,6 %) | 61,8 → 44,4 s (−28,2 %) |
| Linux WebKit (PW) 4 CPU          | 48,4 → 36,1 s (−25,4 %) | 41,5 → 32,3 s (−22,2 %) |
| macOS Chrome                     | 65,4 → 56,4 s (−13,8 %) | 98,8 → 64,8 s (−34,4 %) |
| Windows Chrome                   | 71,1 → 53,6 s (−24,6 %) | 70,6 → 55,6 s (−21,2 %) |

Histórico × agora:

| Indicador (referência histórica) | Agora (SHA `16d55fa7`)      | Situação                                                                                                                                                      |
| -------------------------------- | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CH 44,1 → 26,3 s (−40,5 %)       | 45,4 → 28,2 s (**−38,0 %**) | **reproduzido** (dentro do ruído; o histórico era de um commit anterior às correções da revisão)                                                              |
| NODE 41,4 → 25,6 s (−38,2 %)     | 45,1 → 27,8 s (**−38,4 %**) | reproduzido                                                                                                                                                   |
| heap Python 703 → 322 MiB        | 703,4 → 322,4 MiB           | reproduzido exatamente                                                                                                                                        |
| RSS −24,5 % (NODE)               | −21,1 %                     | parcialmente (menor)                                                                                                                                          |
| 84/84 fingerprints               | 84/84 em 2 runs             | reproduzido                                                                                                                                                   |
| CI −23 % a −47 % (`fcecddfb`)    | **−14 % a −34 %**           | **não reproduzido na mesma faixa**: as VMs da CI variam muito (a base do mesmo ambiente variou 50–99 s entre runs). O número que vale para o SHA atual é este |
| pico do navegador −9,6 %         | −8,7 %                      | reproduzido (ainda abaixo da meta de −15 %)                                                                                                                   |

CPU: o motor A reporta ~65 s de CPU por parse; o navegador não expõe CPU por Worker de forma
confiável — não medido para o motor B.

## F. Compatibilidade

| Navegador               | Evidência                                                                         | Resultado                                                                                 |
| ----------------------- | --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Chrome                  | CI Windows/macOS (Chrome 158 instalado, VM), CH (Chrome 158 headless)             | PASS em VM/contêiner. **Chrome físico do usuário: NT no Lab 4.0** (testado só no Lab 3.0) |
| Edge                    | CI Windows/macOS (Edge 158 instalado, VM)                                         | PASS em VM. **Edge físico: NT**                                                           |
| Firefox                 | CI (Firefox 162, PW) Linux/Windows/macOS                                          | PASS (PW)                                                                                 |
| Safari                  | —                                                                                 | **NT** — WebKit do PW (PASS na CI) **não** é Safari                                       |
| Aba em segundo plano    | CH reporta `visibilityState = visible` mesmo com outra aba na frente (sem evento) | **NT** no contêiner; só testável no computador físico                                     |
| Erros no console        | 18 execuções CH + 10 cenários de resiliência                                      | 0 erros de página                                                                         |
| Navegação entre páginas | —                                                                                 | NT                                                                                        |

## G. Resiliência (CH, Lab 4.0 ligado salvo indicação)

| #     | Cenário                                                       | Resultado                                                                                                                                                                                                                                | Recupera?             |
| ----- | ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------- |
| 1     | prefetch bem-sucedido                                         | 7/7 acertos                                                                                                                                                                                                                              | —                     |
| 2     | prefetch com erro (rede cortada só para o Worker de prefetch) | `done`, 0 acertos, `failed: true`                                                                                                                                                                                                        | sim                   |
| 3     | prefetch com _timeout_ (90 s)                                 | espera 60.000 ms, `done`                                                                                                                                                                                                                 | sim                   |
| 4     | rede cortada para os assets do demoparser2                    | `CLIENT_WASM_LOAD_FAILED @WASM` (o motor precisa do WASM)                                                                                                                                                                                | sim, ao voltar a rede |
| 5     | falha ao carregar o Pyodide                                   | `CLIENT_WASM_ARTIFACT_UNAVAILABLE @ASSETS`                                                                                                                                                                                               | sim                   |
| 6     | falha durante o processamento (CS2 + bytes aleatórios)        | `CLIENT_DEMO_CORRUPTED`                                                                                                                                                                                                                  | sim                   |
| 7     | memória perto do limite (orçamento 400–600 MiB)               | mesmo resultado que a base (§C.6 I1)                                                                                                                                                                                                     | sim                   |
| 8     | "cache cheio"                                                 | NÃO APLICÁVEL: o cache tem no máximo 7 entradas por execução                                                                                                                                                                             | —                     |
| 9–10  | acerto / falta no cache                                       | §C.2                                                                                                                                                                                                                                     | —                     |
| 11    | 3 e 5 execuções seguidas                                      | todas `done`, sem crescimento de RSS                                                                                                                                                                                                     | —                     |
| 12    | Worker encerrado (cancelar)                                   | `CLIENT_CANCELLED`                                                                                                                                                                                                                       | sim                   |
| 13    | aba fechada durante o RUN                                     | nova aba conclui normalmente                                                                                                                                                                                                             | sim                   |
| 14    | aba em segundo plano                                          | NT (§F)                                                                                                                                                                                                                                  | —                     |
| 15    | arquivo inválido (1 MiB aleatório)                            | `CLIENT_DEMO_INVALID` na admissão                                                                                                                                                                                                        | sim                   |
| 16    | arquivo vazio                                                 | `CLIENT_DEMO_INVALID` na admissão                                                                                                                                                                                                        | sim                   |
| 17/20 | 128 MiB + 1 byte                                              | `CLIENT_DEMO_TOO_LARGE` na admissão (76 ms); mensagem do app: "Esta demo tem mais de 128 MiB e não pode ser processada no navegador…"                                                                                                    | sim                   |
| 18/19 | exatamente 128 MiB e 128 MiB − 1 (test60 + zeros)             | **aceitos** pela admissão; o parse termina em `CLIENT_WASM_MEMORY_FAILURE` **também na base** (mesmo código) — efeito do arquivo preenchido com zeros, não do Lab 4.0. **Uma demo real de 128 MiB não foi testada (não há uma pública)** | sim                   |
| —     | demo real grande (cache112, 107 MiB, Lab 4.0)                 | `done` em 39,7 s, 7 acertos                                                                                                                                                                                                              | —                     |

Sem travamento, sem estado inconsistente da interface e sem Worker restante em nenhum cenário.

## H. Hardware

| O quê               | Situação                                                                                                                   |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| testado fisicamente | **nada no Lab 4.0** (o PC do dono foi usado no Lab 3.0)                                                                    |
| simulado            | cgroup 4G / 1–2 CPUs na CI; contêiner 2 vCPU — **não equivalem** a computadores de 4 ou 8 GB                               |
| depende do usuário  | 4 GB, 8 GB, 16 GB+; Chrome e Edge reais; 1 aba e várias; primeiro e segundo plano; repetição; memória antes/durante/depois |

### Instruções para o teste físico (o usuário executa)

1. Abra o laboratório (https://parser-lab-lab.up.railway.app) no Chrome. Se ele estiver dormindo,
   a primeira carga demora ~30 s.
2. Feche os outros programas. No Gerenciador de Tarefas, anote: RAM total, RAM disponível, memória
   do Chrome.
3. Em "Configuração do Motor B", deixe tudo desmarcado (base) e processe a demo test60 com
   **Motor B**, aba ativa. Anote o tempo e o pico de memória do Chrome.
4. Repita marcando "Lab 4.0: cópias aceleradas" e "Lab 4.0: prefetch WASM" (ou Perfil = automático).
5. Repita o passo 4 trocando para outra aba durante o processamento; volte depois de 2 min.
6. Repita os passos 3–5 no Edge.
7. Repita os passos 3–4 com 5 abas abertas (YouTube, Gmail etc.).
8. Envie: capturas do Gerenciador de Tarefas antes/durante/depois e os tempos da tela do
   laboratório. O laboratório já guarda tempos, memória do Worker e visibilidade da aba.

Não é preciso informar senha, token ou qualquer segredo além do token de laboratório que já está
no navegador.

## I. Streaming incremental (investigação — nada foi implementado)

| Etapa               | Pode ser incremental? | Dependências (evidência)                                                                                                                                                                                                                                                                                                       | Risco |
| ------------------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----- |
| Leitura             | **Sim** (já é)        | janelas de 8 MiB via `FileReaderSync`; 15 leituras por chamada                                                                                                                                                                                                                                                                 | Baixo |
| Decodificação       | **Parcial**           | o demoparser2 faz duas passadas: a 1ª (tabelas de envio, _offsets_ dos _fullpackets_) precisa da demo inteira; a 2ª já é dividida por _fullpacket_ (`parse_demo.rs:66–112`, `par_iter`)                                                                                                                                        | Médio |
| Extração de eventos | **Parcial**           | eventos saem por passada, mas o código oficial pede a lista de eventos a partir do inventário (`parser.py:1180–1190`) e escolhe os ticks amostrados a partir de **todos** os eventos (`parser.py:1234`)                                                                                                                        | Alto  |
| Agregação           | **Parcial**           | contagens, mín./máx. e inventário de chaves seriam _online_; mas rounds saem de transições de estado na partida inteira (`_parse_round_state_transitions`, `void_rounds_reset_by_game`, `derive_round_streams_from_tick_evidence`) e o relógio exige a relação linear sobre **todos** os ticks amostrados (`infer_game_clock`) | Alto  |
| Métricas            | **Não**               | o Metrics Engine e o CANONICAL usam rounds válidos, _resets_ anulados e o histórico completo do jogador                                                                                                                                                                                                                        | Alto  |
| Resultado final     | **Não**               | digests canônicos e `forensic_contract_v2` são sobre listas inteiras e ordenadas                                                                                                                                                                                                                                               | Alto  |

O que poderia ser descartado depois de agregar: as linhas brutas de granada (517 mil no test60)
depois da cobertura e do digest — **se** o contrato RAW deixasse de exigi-las inteiras. O que
precisa ficar: eventos (para atribuição a rounds), amostras de ticks (relógio, posições) e rounds.

Conclusão: um futuro experimento só é justificável **depois** de uma decisão do dono sobre o
contrato RAW; como prova de conceito isolada, faria sentido medir apenas "decodificação por
_fullpacket_ + agregados _online_" sem tocar no parser oficial. Ganho principal esperado: memória
(hipótese), não tempo.

## Custo e viabilidade (conceitual; nenhuma mudança feita)

| Fator         | Browser Parser                                                                                                      | Parser oficial (Railway)                           | Híbrido                                            |
| ------------- | ------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- | -------------------------------------------------- |
| CPU / memória | do jogador: ~28 s e ~2,1 GiB de pico no navegador (CH, 60 MiB)                                                      | do servidor: ~54 s e ~1 GiB por parse no contêiner | o servidor só recebe o que o navegador não aguenta |
| custo Railway | perto de zero por parse                                                                                             | cresce com o volume; hoje US$ 5/mês (mínimo)       | intermediário                                      |
| tráfego       | resultado em vez da demo (menos _upload_) — hipótese                                                                | demo inteira                                       | depende da escolha                                 |
| falhas        | dependem do aparelho: aba em segundo plano (~4×, Lab 3.0), pouca RAM, navegador                                     | previsíveis                                        | precisa de regra de escolha confiável              |
| suporte       | mais difícil (variedade de máquinas)                                                                                | centralizado                                       | dois caminhos                                      |
| manutenção    | o motor B depende de Pyodide, pandas do Pyodide e WASM pinados; as cópias aceleradas teriam de virar código oficial | um caminho                                         | o maior custo de manutenção                        |
| experiência   | sem fila; depende do aparelho                                                                                       | fila; tempo estável                                | melhor das duas, se a escolha acertar              |

Processar no navegador **não é custo zero**: transfere CPU, memória e falhas para o computador do
jogador. Esta análise não autoriza nenhuma mudança de arquitetura.

## J. Decisão final

**LAB 4.0 PARCIALMENTE CONCLUÍDO — PENDÊNCIAS IDENTIFICADAS.**

| Critério                                         | Resultado                                                                                       |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------- |
| Isolamento                                       | PASS                                                                                            |
| Equivalência (campos cobertos)                   | PASS                                                                                            |
| Integridade (perda/duplicação)                   | PASS                                                                                            |
| Benchmarks reproduzíveis e identificados por SHA | PASS (CH, NODE, CI); CI com ganho menor que o reportado antes                                   |
| Memória                                          | PASS para o heap Python; **PARTIAL** para o navegador inteiro (−8,7 %, abaixo da meta de −15 %) |
| Cache / orçamento                                | PASS                                                                                            |
| Prefetch (falha e _timeout_)                     | PASS                                                                                            |
| Resiliência                                      | PASS nos cenários executáveis; aba em segundo plano NT                                          |
| CI                                               | PASS (`bun-version` não fixado: PARTIAL menor)                                                  |
| Documentação                                     | PARTIAL — 2 afirmações desatualizadas (§K)                                                      |
| Segurança                                        | PASS — demo privada só local; nenhum segredo exposto                                            |
| Navegadores                                      | PARTIAL — VMs/PW comprovados; Chrome e Edge físicos e Safari NT                                 |
| Hardware                                         | **NOT TESTED** (nada físico no Lab 4.0)                                                         |

Por que não "validado tecnicamente": os critérios de navegador real, aba em segundo plano e
hardware físico não têm evidência nesta missão, e a meta de memória do navegador inteiro não foi
atingida. Por que não "reprovado": nenhuma divergência, nenhum travamento e nenhuma falha de
segurança foram encontrados; todas as correções têm teste que detecta a regressão.

## K. Próximas ações

**Concluídas nesta missão:** auditoria do estado; checagem dos pinos; 2 runs de CI verdes no SHA
atual (incluindo `workflow_dispatch`); testes de propriedade (CPython, Pyodide), vitest (55),
pytest (61); 14 mutações; teste real do I1 no navegador; equivalência A × B com cadeia de
contrato; benchmarks CH, NODE e motor A; resiliência (16 cenários); 1 × 2 Workers.

**Dependem do usuário:** o teste físico da §H (Chrome e Edge, 1 e várias abas, primeiro e segundo
plano, máquina de 4/8/16 GB se houver) e, se possível, um Mac com Safari.

**Correções recomendadas (não feitas; nenhuma é indispensável para a equivalência):**

1. Reduzir o limite de espera do prefetch (hoje 60 s) ou medi-lo a partir do fim do carregamento —
   um Worker de prefetch travado custa até 60 s ao usuário.
2. Atualizar `PARSER_LAB_4_ENVIRONMENT_MATRIX.md` e o resumo do `PARSER_LAB_4_FINAL_REPORT.md`: os
   ganhos de CI ali (−23 % a −47 %) são do commit `fcecddfb`; no SHA atual são −14 % a −34 %.
   Os números históricos de CH/NODE não citam o SHA do código.
3. Fixar `bun-version` no workflow.
4. Separar, na matriz, "max WASM do motor" e "instância do prefetch" (hoje somados pelo M6).

**Investigações futuras:** teste físico; perfil Avançado em máquina com ≥ 8 núcleos; uma demo
real perto de 128 MiB; prova de conceito de streaming só depois de decidir o contrato RAW.

**Não iniciar ainda:** Lab 5.0, streaming incremental, threads no WASM, qualquer passo para
produção ou merge do PR #634.

## Como reproduzir

```bash
# testes rápidos (mesmos da CI)
python lab/parser-lab/accel/test_accel_equivalence.py 3000
PYODIDE_DIR=… WHEELS_DIR=… node lab/parser-lab/accel/pyodide_property_test.mjs 1000
npx vitest run src/lib/browser-official/__tests__ lab/parser-lab/frontend/__tests__
(cd lab/parser-lab && python -m pytest -q tests)

# saída inteira (Node/Pyodide): base e Lab 4.0, depois comparar
DEMO=test60.dem OUT=base.json INCLUDE_PARSED=1 LAB_PREIMPORT=1 PYODIDE_DIR=… WHEELS_DIR=… \
  IDENTITY_FILE=… npx vitest run --config scripts/browser-official/lab/vitest.lab.config.ts run-node
# idem com LAB_ACCEL=all LAB_PREFETCH=1 → lab.json
python scripts/browser-official/lab/compare.py ref_cpython.json lab.json out.json

# navegador: página official-lab (build com NODE_ENV=development VITE_BROWSER_OFFICIAL_PARSER=lab)
# ?accel=1&prefetch=1&preimport=1  [&pfworkers=2] [&pfwait=none] [&budget=<bytes>]
node scripts/browser-official/lab/chrome-driver.mjs test60.dem label http://127.0.0.1:4180 0
```

Como interpretar falhas: `CLIENT_DEMO_INVALID` / `CLIENT_DEMO_TOO_LARGE` = admissão (arquivo);
`CLIENT_WASM_ARTIFACT_UNAVAILABLE` / `CLIENT_WASM_LOAD_FAILED` = assets (rede); `CLIENT_DEMO_CORRUPTED`
= demo inválida; `CLIENT_WASM_MEMORY_FAILURE` / `CLIENT_PARSE_FAILED @RUN:PythonError` (MemoryError) =
orçamento de memória; `CLIENT_CANCELLED` = cancelado. `lab.prefetch.failed: true` com `done` =
prefetch falhou e tudo rodou ao vivo (resultado não muda). Diferença em `timings_ms` é esperada;
qualquer outra diferença na comparação reprova.
