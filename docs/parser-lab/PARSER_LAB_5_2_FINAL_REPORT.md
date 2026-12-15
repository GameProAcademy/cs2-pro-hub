# CS2 PRO — Browser Parser Lab 5.2 — Relatório final

**Data:** 2026-12-14. **Laboratório, sem merge e sem deploy.**

| Item | Valor |
|---|---|
| Branch | `lab/parser-lab-5-2` |
| Base | `lab/parser-lab-5-1` @ `db3ea85de87f` |
| Draft PR | #641 (base `lab/parser-lab-5-1`) |
| SHA final | §I |

**Legenda de evidência:**
- **FÍS** — computador físico do usuário;
- **CI** — GitHub Actions;
- **CT** — contêiner;
- **HL** — headless;
- **UNIT** — teste unitário;
- **DOC** — só documentado.

## A. Resultado executivo

O Browser Parser 5.2 é um motor (cs2parser 3.1.1 + adaptador) que reproduz o contrato do `demoparser2==0.42.2` para o código oficial.

| Dimensão | Resultado | Evidência |
|---|---|---|
| Equivalência, demos válidas | **6/6 EQUIVALENT, 0 diferenças**: test60, cache112, ancient329, mirage266, demo362, mirage391 (pequenas, médias e grandes; cache, ancient e mirage; pública, FACEIT e GC) | CT |
| Navegador | equivalente no Chrome headless (CT e CI) e **fisicamente** no Edge 159 (test60) e no Chrome 158 (test60 e cache112) | FÍS, CI, HL |
| Tempo total vs. Lab 4.0, mesmo contêiner | **−5% a −23%** no código final (o 5.1 era +12% a +21%) | CT |
| Memória vs. Lab 4.0, faixa do navegador | **+2,4% (test60) e +13,1% (cache112)**, médias das rodadas finais; o 5.1 era +46% em cache112 | CT |
| Memória vs. Lab 4.0, demos grandes | +11% a +41% (variação grande entre rodadas) | CT |
| OOM de ancient329 do 5.1 | **resolvido** | CT |
| Ciclo de vida | supervisor com lease, heartbeat independente do motor, cancelamento atômico no commit, recuperação e concorrência | UNIT, HL, CI, FÍS |
| Integração híbrida | contratos preparados (tipos, testes, matriz de fallback); **nenhuma integração implementada** | DOC + UNIT |

**Classificação final: NOT READY — "pronto para integração com ressalvas", e não READY FOR HYBRID INTEGRATION.** Os gates de memória e de navegador têm itens não atingidos ou não verificados (§J).

## B. Comparação Lab 4.0 × Lab 5.1 × Lab 5.2

Mesmo contêiner, rodadas alternadas. Tempos em segundos (medianas); picos em MiB.

| Indicador | Lab 4.0 | Lab 5.1 | Lab 5.2 |
|---|---|---|---|
| Tempo total test60 | 72,8 | 81,8 | **69,1** |
| Tempo total cache112 | 82,2 | 96,9 | **71,2** |
| Tempo total ancient329 | 272,2 | OOM | **231,0** |
| Parsing (chamadas ao parser) test60 / cache112 | 12,1 / 22,4 (chamadas dp2) | passe 14–21 s + chamadas (relatório 5.1) | 8,2 + 1,2 / 12,6 + 1,0 (passe + chamadas) |
| Python oficial + HOT (resto) test60 | ~60 | ~10 s acima do B (relatório 5.1) | ~60 |
| Pico de RSS test60 / cache112 | 1.948 / 1.929 (médias de 3 rodadas) | 2.083 / 2.833 | 1.995 / 2.183 (médias de 3 rodadas finais) |
| Heap JS no fim test60 / ancient | 95 / 95 | (retido 394 / 1.277) | 169 / 314 |
| Heap do Python (Pyodide) | test60 703, cache112 325–763, ancient 2.499 MiB | — | o mesmo, com ±30 MiB entre rodadas (test60 675–703) |
| Equivalência | referência | test60, cache112 | 6 demos + físico |
| OOM | não | sim (ancient) | não |
| Ciclo de vida | — | headless, sem motor real | UNIT, HL, CI e FÍS com o motor real |
| Recuperação | — | headless | FÍS: reload e aba fechada → tentativa 2 EQUIVALENT |

## C. Equivalência

Matriz completa: `PARSER_LAB_5_2_EQUIVALENCE_MATRIX.md`.

**Demos válidas, cadeia completa (`compare.py`, exato e sensível a tipo):**

| Demo | Folhas comparadas | Diferenças |
|---|---|---|
| test60 | 9.697.112 | 0 |
| cache112 | 11.846.974 | 0 |
| ancient329 | 37.696.449 | 0 |
| mirage266 | 31.821.681 | 0 |
| demo362 | 34.451.125 | 0 |
| mirage391 (modo digest) | 1.094 digests + 248.746 folhas | 0 |

**Por chamada:**
- digests de 58/58 respostas (test60), local e CI;
- binário = JSON byte a byte em 54/54 frames + pacote;
- replay cache112: 53 EQUAL + 1 `EQUAL_AS_SET`.

**`EQUAL_AS_SET` só em `list_game_events`, provado:**
- a referência devolve um AHashSet de ordem aleatória (3 processos, 3 ordens);
- o código oficial converte em conjunto e ordena.

**Achado e corrigido — `player_bullet_hit`:** o 5.1 falhava de propósito nesse evento, que o código oficial pede sempre que ele aparece. Com isso, ancient329 tinha 192.889 diferenças. Agora tem 0.

**FAIL documentado — `bitflip64`, caminho de erro:**
- o cs2parser aborta numa mensagem de evento estruturalmente inválida e o adaptador falha fechado;
- o demoparser2 degrada: todos os eventos ficam indisponíveis, mas o HOT sai;
- nenhum dado errado é produzido; no híbrido, vai para o servidor.

## D. Performance e memória

Relatórios: `PARSER_LAB_5_2_BENCHMARK_REPORT.md` e `PARSER_LAB_5_2_MEMORY_ANALYSIS.md`.

**Gargalo do 5.1, medido:**
- estruturas retidas: 394 MiB no test60 e 1.277 MiB no ancient;
- binário passando pelo JSON;
- Python inalterado — a hipótese de GC do 5.1 não se repetiu.

**Mudanças:**
- typed arrays;
- conjuntos internados;
- frames colunares + GPF1 direto;
- dirty tracking (passe test60 12,4 → 7,7 s);
- liberação após o passe (ancient: retido 1.277 → 366 MiB).

**Transporte escolhido:** binário GPF1, mais rápido que JSON em todas as chamadas grandes.

**Gargalo remanescente:** memória do passe não devolvida ao sistema antes do Python (o Worker não fica ocioso). Próximo passo medido: passe num Worker próprio (memória §5). **Não implementado.**

## E. Worker e ciclo de vida

Relatório: `PARSER_LAB_5_2_WORKER_LIFECYCLE_REPORT.md`.

**Corrigidos:**
1. Heartbeat no mesmo event loop do parse (provado bloqueado) → supervisor em Worker separado; o motor só manda checkpoints.
2. `STALE_MS` de 15 s → 30 s para o supervisor + `engineSilenceMs` de 300 s, medido sobre o maior silêncio do Python oficial.
3. `finish()` ignorava cancelamento → commit atômico que perde para um cancelamento gravado.
4. Dono sem fencing → `lease`.
5. Corrida de criação entre duas abas → `ensure()`, achado no Chrome.

**Validado fisicamente:**
- 1º plano;
- aba oculta até o fim;
- cancelamento (107 ms no Edge, 90 ms no Chrome);
- reload e aba fechada → interrupted → tentativa 2 EQUIVALENT;
- dois supervisores no mesmo milissegundo → um claim;
- recusa acima de 128 MiB.

**Não validado fisicamente:**
- janela minimizada;
- freeze e descarte reais;
- perda de rede;
- duas abas reais (feito com dois Workers numa aba).

## F. Compatibilidade

Relatório: `PARSER_LAB_5_2_BROWSER_COMPATIBILITY.md`.

| Navegador | Execuções | Resultado |
|---|---|---|
| **Edge 159 físico** | 6 | EQUIVALENT |
| **Chrome 158 físico** | 5 (4 EQUIVALENT + 1 cancelamento) | EQUIVALENT + cancelamento |
| Chrome headless (CT e CI) | — | EQUIVALENT nos dois motores |
| Firefox, Safari | — | **NOT TESTED** |

Os tempos físicos variam demais (passe de 3,6 a 37,4 s) para comparar motores. A comparação controlada é a do contêiner.

## G. Arquitetura híbrida

Documento: `PARSER_LAB_5_2_HYBRID_INTEGRATION_READINESS.md`. Código: `lab/parser-lab-5-2/hybrid/contracts.ts` + 5 testes.

**Preparado:**
- contrato de capacidade (limites medidos);
- contrato de execução engine-agnostic com transições;
- idempotência por motor e versão (a chave do 5.1 era insuficiente);
- classificação candidato / validado / oficial / divergente;
- autoridade do servidor;
- estratégia de validação shadow;
- matriz de fallback (18 condições).

**Deliberadamente não implementado:** roteador, fallback automático, upload paralelo, tabela no banco, shadow no servidor.

## H. Segurança e isolamento

Relatório: `PARSER_LAB_5_2_SECURITY_REVIEW.md`.

| Verificação | Resultado |
|---|---|
| Alterações no diff | só `lab/parser-lab-5-2/**`, `docs/parser-lab/PARSER_LAB_5_2_*.md` e `.github/workflows/parser-lab-5-2.yml` (§I) |
| Produção | nenhuma chamada a Lovable, Railway de produção ou banco; nenhum deploy, nenhum merge |
| Laboratório Railway | usado apenas como origem de página no teste físico (sem nenhuma alteração ou requisição de escrita) |
| Demos privadas | nunca saíram do contêiner nem do navegador do usuário |
| Logs | sem segredos |
| `main` | não tocado; mudou por terceiros (`fc00f5a3b5e4`) |
| PR #634 (`c6ab210a718b`) e #638 (`db3ea85de87f`) | intactos |
| PR #635 | estava **fechado por terceiros** (21:57Z, antes do início desta missão); não tocado |

**No computador do usuário ficaram, criados por esta missão:**
- `Downloads\cs2pro-lab52\probe.html` (sonda);
- registros de laboratório no IndexedDB e no Cache Storage (test60 pública) da origem do laboratório, no Edge e no Chrome;
- um artifact privado "Lab 5.2 sonda de capacidades".

Nada foi apagado.

## I. GitHub

| Item | Valor |
|---|---|
| Branch | `lab/parser-lab-5-2` |
| Commits (base `db3ea85`) | `29c7ca9`, `afd7567`, `d2d0d67`, `a4a3b37`, `0d1fcf2`, `af732f0`, `b056900`, `1fcce07`, `cb8b011`, `ccf824a`, `2e7f03c` + o commit das correções da auditoria (SHA final no PR #641) |
| PR | #641, Draft, base `lab/parser-lab-5-1` |
| Workflow | `.github/workflows/parser-lab-5-2.yml`, só `push` na branch do laboratório + `workflow_dispatch`, sem `continue-on-error` |

**Jobs do workflow:**
- (1) unitários (35) + digests e paridade binária;
- (2) motor de navegador headless nos dois motores com `REQUIRE_EQUIVALENT` + sonda de ciclo de vida com asserts.

Runs verdes (2/2 jobs): 49424397625 (`ccf824a`) e 49432585389 (`2e7f03c`). A do commit final está no PR.

## J. Matriz de gates

| Gate | Item | Estado | Evidência |
|---|---|---|---|
| A Funcionalidade | adaptador, contrato, resultado válido, demos pequenas/médias/grandes | **PASS** | 6 demos EQUIVALENT no código final `g` (CT); mirage391 em modo digest |
| B Equivalência | chamadas cobertas, sem diferença inexplicada, sem prop inventada, sem None → zero | **PASS** (demos válidas), com ressalvas: mirage391 só em modo digest (igualdade exata por hash de subárvore, sem a comparação completa, que estourou a memória do comparador; o auditor classificou como PARTIAL); `bitflip64` FAIL no caminho de erro, explicado | §C |
| C Performance e memória | benchmark reproduzível, gargalos investigados, regressão de tempo corrigida, OOM evitável resolvido, pico documentado | **PARTIAL** | tempo PASS (−5% a −23%); memória +13% (cache112) e +11–41% (grandes) **sem paridade** |
| D Worker e persistência | heartbeat, cancelamento, recuperação, concorrência, IndexedDB, ciclo de vida | **PARTIAL** | PASS em UNIT, CI e FÍS (incluindo aba oculta real por 44 s); o cenário `hiddenTab` headless não ocultou a aba e não conta; minimizado, freeze e descarte reais NT |
| E Navegadores | Chrome físico, Edge físico, demais documentados, simulado separado | **PARTIAL** | Edge e Chrome FÍS **PASS**; Firefox e Safari **NOT TESTED** |
| F Arquitetura híbrida futura | contratos, idempotência, candidato, autoridade, fallback, shadow, interfaces; nada integrado | **PASS** (como preparação: DOC + UNIT) | `hybrid/contracts.ts` |
| G Segurança e isolamento | produção, demos privadas, segredos, dependências, escopo | **PASS** | §H |
| H Entrega | código, testes, CI verde, relatórios, auditoria, Draft PR, sem merge/deploy | **PASS** | CI verde no HEAD (§I); auditoria §M |

## K. Próxima fase

`PARSER_LAB_5_2_NEXT_PHASE_PLAN.md`: HYBRID PARSER INTEGRATION 1.0, em 8 etapas, com critérios de aceite.

**Decisão do dono antes de começar — qual motor de navegador entra na integração:**

| Motor | A favor | Contra |
|---|---|---|
| 5.2 (cs2parser + adaptador) | mais rápido no contêiner (−5% a −23%) | +2% a +13% de memória na faixa do navegador; depende de internals do cs2parser (isolados e com contrato) |
| Oficial dp2 WASM | sem o acoplamento ao cs2parser | o caminho mais lento |

Os dois são equivalentes ao oficial.

## L. Pendências reais

| Pendência | Motivo | Evidência / impacto |
|---|---|---|
| Paridade de memória em demos grandes e cache112 | passe e store do adaptador retidos durante o Python | memória §4; proposta medida §5 (passe em Worker próprio) |
| `bitflip64` (caminho de erro) | o cs2parser aborta onde o demoparser2 degrada | matriz §5; impacto: fallback para o servidor |
| Firefox e Safari | sem acesso a esses navegadores | NOT TESTED |
| Minimizado, freeze e descarte reais, perda de rede | não reproduzidos fisicamente | ciclo de vida §4 |
| Máquinas de 4 e 8 GB | sem hardware | NOT TESTED; o modelo de capacidade é conservador |
| Tempo físico ~3× o contêiner | HIPÓTESE: prioridade de janela sem foco no Windows | precisa de medição controlada pelo usuário |

## M. Auditoria independente

Feita por um agente separado, só leitura, sobre o HEAD `2e7f03c`: diff, testes rodados de novo, CI, dados brutos × relatórios, código de risco e estado do GitHub.

| Item | Classificação do auditor |
|---|---|
| Escopo do diff (72 arquivos, todos dentro do laboratório; sem `.dem`, segredos ou SteamIDs de jogador) | PASS |
| Workflow | PASS |
| Testes locais (31/31; digests 58/58; binário 54/54) | PASS |
| Estado do GitHub | PASS |
| Números × dados brutos | PARTIAL |
| Revisão de código | PARTIAL |
| Gates | PARTIAL |

**Achados e o que foi feito:**

| Achado | Ação |
|---|---|
| Coluna f32 arredondava em silêncio um double não-f32 (`columnar.ts`) | **Corrigido:** agora recusa (erro explícito). Teste novo. |
| Timeline perdia a transição 0 → −0 (`columns.ts`, `===`) | **Corrigido:** `Object.is`. Teste novo. `compare.py` não distingue −0 (limitação do comparador, registrada). |
| `superviseRun` nunca resolvia se o IndexedDB falhasse no claim | **Corrigido:** resolve `failed`. Teste novo. |
| `findOpenByDemo` ignorava runs interrompidos | **Corrigido.** Teste novo. |
| Laço de espera do `headless.mjs` podia ignorar o limite de tempo | **Corrigido.** |
| Números de memória: rodadas omitidas; ancient "5,2 GiB" (era 5,10); contagem do Chrome; Edge citado com cache112 | **Corrigidos nos relatórios.** As médias agora usam todas as rodadas finais. |
| `hiddenTab` headless contado como PASS; CI checava só 6 dos 9 cenários | Corrigido: o relatório não conta o cenário e a CI agora verifica 8. |

**Depois das correções, as 6 demos rodaram de novo no código final** (rodada `g`): todas EQUIVALENT. Digest test60 58/58 + binário 54/54; replay cache112 53 + 1; unitários 35/35.

**Ressalvas do auditor que ficam:**
- mirage391 só em modo digest;
- "demos privadas nunca saíram" só é verificável no repositório;
- os contratos híbridos são preparação (DOC + UNIT), não execução.
