# CS2 PRO — Parser Lab 5.1 — Relatório final

**Data:** 2026-12-14. **Somente laboratório.**

| Item | Valor |
|---|---|
| Branch | `lab/parser-lab-5-1` |
| SHA de origem | `770908a4b92b1056d0b28fc6b51d30c7b25a1522` (`lab/parser-lab-5-0`, árvore limpa na criação) |
| SHA final | ver §7 e §8 |

**Estados usados:**
- PROVADO — evidência reproduzível nesta missão;
- HIPÓTESE;
- NOT TESTED;
- BLOCKED;
- FAIL.

## 1. Resumo executivo

- **Equivalência: alcançada.** O adaptador faz o cs2parser 3.1.1 responder às chamadas que o código oficial faz ao demoparser2.
  - **test60:** 57 respostas são **idênticas célula a célula** às do demoparser2 0.42.2, e 1 é idêntica como conjunto (a ordem de `list_game_events`, que o código oficial lê como conjunto). O mesmo vale nas 58/58 da CI.
  - **cache112:** 53 idênticas e 1 idêntica como conjunto.
  - **Cadeia completa** (cs2parser + adaptador + Python oficial, comparada ao CPython oficial): **EQUIVALENT, 0 diferenças**. São 9.697.112 folhas (test60) e 11.846.974 (cache112), em 12 execuções e na auditoria binário × JSON.
- **Desempenho: o motor novo não é superior.** No único ambiente medido (Node + Pyodide, 2 vCPU):
  - o tempo total foi **12% a 21% maior** que o do Lab 4.0;
  - o pico de memória foi **20% a 50% maior**.

  O tempo é dominado pelo Python oficial, que é o mesmo nos dois. Reproduzir o demoparser2 exatamente custa 14–21 s de passe, e não os ~2,4 s do cs2parser cru.
- **Navegador:** o motor E **não foi medido no Chrome/Edge** (o adaptador roda só no Node).
- **Worker/IndexedDB:** módulo de persistência e recuperação implementado.
  - Testado com IndexedDB simulado (6 testes).
  - Testado no Chrome real, **headless em contêiner**: 5 cenários.
  - Teste físico: **NOT TESTED**.
- **Arquitetura híbrida:** documentada, sem integração.
- **Isolamento:** nada fora do laboratório foi tocado (§ Gate 7).
- **Decisão: C — MANTER LAB 4.0** como motor do Browser Parser. O adaptador fica aprovado como **resultado de laboratório**: prova de equivalência e base técnica para uma versão de navegador (§30).

## 2. Arquitetura inicial

**Lab 4.0** (PR #634, Draft, `c6ab210a`):
- Pyodide 314.0.8 roda o Python oficial;
- o Python chama o demoparser2 0.42.2 WASM pela ponte síncrona `gpBridge`;
- cada chamada relê a demo, em janelas de 8 MiB;
- transporte binário GPF1 e eventos em lote.

**Lab 5.0** (`770908a`) mostrou três coisas:
- o cs2parser cru lê a demo em ~2,4 s;
- os dados brutos são, em grande parte, idênticos;
- ele não substitui o demoparser2 sem adaptação: 67/82 props diretas, `round_end` ausente em GAMEPLAY e ângulos diferentes.

## 3. Arquitetura final (laboratório)

`.DEM → demoScan (ordem das mensagens) → cs2parser 3.1.1 (um passe; ganchos síncronos) → store do adaptador → gpBridge (JSON ou GPF1/GPB1) → Python oficial em Pyodide → HOT`

| Peça | Arquivo | Papel |
|---|---|---|
| Scan | `lab/parser-lab-5-1/adapter/demoScan.ts` | frames, snappy, `CDemoPacket.data`, ids das mensagens, `net_Tick`, SendTables, ClassInfo |
| Adaptador | `adapter/cs2parserBridge.ts` | ganchos no cs2parser; snapshots por fronteira de pacote; coleta; eventos; frames |
| Regras portadas | `adapter/demoparser2Semantics.ts`, `adapter/dp2Names.ts`, `adapter/weapindicies.json` | regras do código-fonte do demoparser2 0.42.2 |
| Transporte binário | `adapter/gpf1.ts` | o mesmo formato que o shim decodifica |
| Host | `host/node-host51.ts`, `run.lab51.ts` | cópia do host do Lab 4.0 + `GOLDEN_OUT` + `BRIDGE=cs2parser` |
| Ciclo de vida | `lifecycle/runStore.ts`, `runner.ts`, `pageLifecycle.ts`, `lifecycle/browser/*` | registros de execução em IndexedDB |

**Ganchos no cs2parser 3.1.1** (detalhes internos; a integridade é conferida a cada execução):
1. leitura de `reader._listenerEpoch` no topo de `parsePacket`, que marca o início de cada pacote;
2. `Proxy` sobre `reader.entities`, que vê criação e exclusão de entidades de forma síncrona;
3. `Proxy` de escrita sobre as `properties` de cada entidade, que vê a primeira escrita de cada chave e as escritas dos campos de regras;
4. import direto do chunk fixado `replayKeys-Bg_Q5SFA.mjs` (snappy) e `entityParser-CRY9Z89M.mjs` (protobuf do serializer).

Se as contagens dos ganchos e do scan divergem, todas as chamadas falham (`hook-integrity-mismatch`).

## 4. Auditoria do Lab 5.0 (leitura)

| Item | Estado |
|---|---|
| Branch `lab/parser-lab-5-0` | `770908a4b92b…`, sem commits posteriores |
| `lab/parser-lab-4-0` / PR #634 | `c6ab210a718b`, Draft, aberto, atualizado em 2026-12-14T03:40:43Z (não tocado) |
| `lab/server-parser-optimization-1-0` / PR #635 | `cd4cc8bb0e87`, Draft, aberto, atualizado em 2026-12-14T15:53:42Z (não tocado; leitura só por `git show`) |
| `main` | `d8d768802ceb` (mudou em 12/12 por outros; não tocada) |
| Contrato | o Python oficial monta o HOT a partir dos frames do demoparser2: 58 chamadas em test60, 54 em cache112 |
| Cadeia oficial | `scripts/browser-official/lab/compare.py` (exata, sensível a tipo) |

## 5. Implementações realizadas

1. Adaptador completo para as 7 formas de chamada:
   - `parseHeader`, `listGameEventsNormal`, `listUpdatedFieldsNormal`;
   - `parseEventFrame`/`parseEventFrames`, `parseTicksFrame`, `parseGrenadesFrame`, `parsePlayerInfoFrame`;
   - em JSON e em GPF1/GPB1.
2. Captura de golden (`GOLDEN_OUT`), replay e diff célula a célula (`tools/replay.lab51.ts`, `tools/frame_diff.py`).
3. Digests do golden público (`golden/test60.digests.json`, SteamIDs só como SHA-256) e teste na CI.
4. Fechamento seguro: demo ilegível → todas as chamadas com erro.
5. Módulo de ciclo de vida (IndexedDB) + prova no Chrome headless.
6. Workflow `.github/workflows/parser-lab-5-1.yml` (só a branch do laboratório e os caminhos do laboratório).

## 6. Arquivos modificados

Todos novos, dentro do laboratório. Nenhum arquivo existente fora deles foi alterado (`git diff --name-only 770908a4b..HEAD`):
- `lab/parser-lab-5-1/**` (adaptador, host, ciclo de vida, testes, ferramentas, golden público em digests, resultados);
- `docs/parser-lab/PARSER_LAB_5_1_{FINAL_REPORT,EQUIVALENCE_MATRIX,BENCHMARK_REPORT,HYBRID_ARCHITECTURE_PREPARATION}.md`;
- `.github/workflows/parser-lab-5-1.yml`.

## 7. Commits

| SHA | Conteúdo |
|---|---|
| `770c8359f` | ponte, scan da ordem das mensagens, replay e diff |
| `473fa038d` | frames idênticos em test60/cache112; módulo de ciclo de vida |
| `a5d7b77c7` | transporte binário, fechamento seguro, digests na CI, ciclo de vida no Chrome real, relatórios |
| `871401a0d` | CI com o lockfile do repositório (bun), actions fixadas |
| (último) | este relatório e o resultado de ancient329 |

Nenhum force-push e nenhum rebase.

## 8. Branch

`lab/parser-lab-5-1`, criada de `lab/parser-lab-5-0` @ `770908a`. O SHA final está no PR (§9).

## 9. PR

Draft PR aberto apenas depois desta implementação, sem merge. O link e o número estão na entrega final.

## 10. Dependências

| Dependência | Versão | Onde | Observação |
|---|---|---|---|
| cs2parser | 3.1.1 (MPL-2.0) | `lab/parser-lab-5-1/package.json` + lock | só no laboratório; o adaptador depende de detalhes internos desta versão |
| fake-indexeddb | 6.2.9 (dev) | idem | testes |
| Pyodide | 314.0.8 | imagem de laboratório | igual ao Lab 4.0 |
| demoparser2 | 0.42.2 (fonte do fork P11) | referência das regras e do golden | não é dependência de execução do motor E |

Nenhuma dependência da aplicação ou da produção mudou.

## 11. Mapeamento das 82 propriedades

Tabela completa, prop a prop, em `PARSER_LAB_5_1_EQUIVALENCE_MATRIX.md` §3. Cobre as 90 pedidas pelo código oficial; test60 tem coluna para 82 e cache112 para 84.

Resultado: **90/90 EQUAL nas duas demos.**
- Isso inclui as 15 que o 5.0 marcou como "exigem derivação": ângulos, velocidade, `game_time`, nome e munição da arma, `*_total` de dano.
- As props sem coluna faltam igualmente nos dois.
- Nenhum None virou zero e nenhum zero virou None (contagens por coluna na matriz).

## 12. Tratamento dos eventos

| Grupo | Como | Resultado |
|---|---|---|
| Eventos brutos (`GE_Source1LegacyGameEvent`) | chaves e tipos do `parse_key`; extras `user`/`attacker`/`assister`/`victim` com X/Y/Z no estado da posição da mensagem no pacote; campos internos removidos; `hitgroup` em texto | EQUAL (todas as chamadas de evento, 2 demos) |
| Eventos que precisam de entidades primeiro (`inferno_startburn`, `decoy_started`, `inferno_expire`) | estado após o pacote | EQUAL |
| De mensagem: `fire_bullets`, `rank_update`, `server_cvar`, `chat_message`, `server_message` | handlers dedicados | EQUAL |
| De entidade: `round_end` (incluindo a linha de criação no tick 1), `round_start`, `round_officially_ended`, `cs_win_panel_match` | log exato de escritas na entidade de regras | EQUAL |
| `player_connect` (removido) | quadro vazio | EQUAL |
| `player_bullet_hit` | **não reproduzido**: erro explícito se aparecer | não ocorreu nas demos |

## 13. Tratamento dos ângulos

- **Causa raiz (PROVADA no código):** `m_angEyeAngles` usa o codificador `qangle_precise`, um inteiro de 20 bits por componente.
  - O demoparser2 calcula `k as f32 * 360.0 / (1<<20) as f32 - 180.0` em **f32** (`decoder.rs` `read_bit_coord_pres`).
  - O cs2parser faz a mesma conta em **f64**.
- O valor do cs2parser é exato. Daí o adaptador recupera `k` sem perda e refaz a conta do demoparser2 em f32. Um valor fora da grade gera erro.
- **Não há tolerância.** pitch/yaw = 49.480 e 55.748 linhas EQUAL. O 5.0 tinha 1.261/4.096.
- Não é preciso pedir mudança ao cs2parser: os dois parsers estão corretos, cada um na sua precisão.

## 14. Equivalência do contrato HOT

| Demo | Execuções EQUIVALENT | Folhas | Diferenças |
|---|---|---|---|
| test60 | 6 (E JSON ×3, E binário ×2, auditoria binário × JSON ×1) | 9.697.112 | 0 |
| cache112 | 4 (E JSON ×2, E binário ×2) | 11.846.974 | 0 |
| ancient329 (pública, 329 MB) | **0 — OOM** (B: EQUIVALENT) | — | NOT VERIFIED |
| CI GitHub (outra máquina) | digest de 58/58 respostas = golden | — | 0 |

**Gate `CS2PRO_ADAPTER_EQUIVALENCE_GATE`: PASS nas demos válidas testadas.**
- Ressalvas:
  - a ordem de `list_game_events` (consumida como conjunto);
  - 1/6 demos corrompidas com desfecho diferente (§21);
  - as hipóteses listadas na matriz §6.
- Não se afirma equivalência universal.

### 14.1 ancient329

Evidência: `lab/parser-lab-5-1/results/ancient329.json`. Contêiner com 8.023 MiB de RAM total.

| Execução | Resultado |
|---|---|
| CPython oficial (referência) | 259,7 s, 4.208 MiB |
| **B (Lab 4.0)** | **EQUIVALENT, 37.696.449 folhas, 0 diferenças**; 329,8 s; pico de 5.195 MiB |
| **E (adaptador), cadeia completa** | **FAIL — falta de memória.** O kernel encerrou o processo por OOM em 2 tentativas (pico registrado de 5,9 GiB). Não houve saída, então a equivalência **não foi verificada** |
| E, só o passe do adaptador (`tools/collect.lab51.ts`) | 52,9 s; pico de 2.083 MiB; 185.981 pacotes nos ganchos = scan; 185.922 coletas; 2.225.408 linhas de granada |

**Observações:**
- `player_bullet_hit` aparece nesta demo. O código oficial não pede esse evento (nenhuma ocorrência no Python), então ele não entra no contrato. O adaptador apenas o registra como não suportado.
- A segunda tentativa liberou o estado do passe antes do Python. Não bastou, e a mudança foi revertida sem commit.
- **Conclusão PROVADA:** em demo grande, E precisa de mais memória que B, que cabe no mesmo ambiente. Isso reforça o FAIL do Gate 3.

## 15. Comparação com o Lab 4.0

Mesmo contêiner, rodadas alternadas, os dois EQUIVALENT:

| Demo | B (Lab 4.0) mediana | E (adaptador) mediana | Diferença |
|---|---|---|---|
| test60 | 82,9 s | 97,7 s (JSON) / 100,4 s (binário) | +18% / +21% |
| cache112 | 94,1 s | 105,5 s / 110,6 s | +12% / +18% |

## 16. Performance

Detalhes em `PARSER_LAB_5_1_BENCHMARK_REPORT.md`.

| Parte | B (Lab 4.0) | E |
|---|---|---|
| Parser (lado JS) | 13,5–25,5 s | 17,6–24,2 s |
| Python oficial | 58–70 s | 73–85 s (HIPÓTESE: pressão do heap JS do store) |
| Evolução do passe do adaptador | — | 160 s → 14–21 s durante a missão |

## 17. Memória

| Medida | B | E |
|---|---|---|
| Pico de RSS do processo (Node + Pyodide) | 1.778–2.183 MiB | 2.097–2.922 MiB |

Causas conhecidas em E:
- demo inteira em memória (B: janelas de 8 MiB);
- linhas do tempo de todas as props;
- classes extras armazenadas (141–155) para reproduzir `list_updated_fields`.

Memória por Worker no navegador: NOT TESTED.

## 18. CPU

Tempo de usuário: B 81–103 s; E 106–134 s. Em E, o tempo de CPU passa do tempo de parede, porque a coleta de lixo do V8 roda em threads auxiliares.

## 19. Worker lifecycle

O Worker grava claim, heartbeat (2 s), progresso, cancelamento, resultado e erro no IndexedDB (`runPersisted`).

A página:
- relê o registro no início, em `resume`/`visible`, por aviso no BroadcastChannel e por sondagem;
- registra `visibilitychange`, `freeze`, `resume`, `pagehide`, `pageshow` e `document.wasDiscarded`.

Sem áudio silencioso. Wake Lock não usado.

**Edge** (atraso de ~9 min no 5.0, com a página oculta):
- o 5.0 mostrou que o Worker tinha terminado e que o atraso estava no thread principal congelado;
- com o resultado gravado pelo próprio Worker, a página encontra o resultado ao voltar, sem depender da mensagem;
- **físico NOT TESTED** nesta missão.

## 20. IndexedDB

PROVADO, com IndexedDB simulado (`tests/lifecycle.test.ts`, 6 testes) e no Chrome 158 headless (`results/lifecycle_headless.json`):

| Cenário (Chrome headless, contêiner) | Resultado |
|---|---|
| 1º plano, 4 s | `done`, resultado no IndexedDB |
| Página congelada 5 s (CDP `Page.setWebLifecycleState`) | `done`; o Worker não pausou (6.013 ms para 6 s de trabalho); o evento `freeze` não foi registrado pelo navegador headless |
| Página fechada no meio, reaberta | `running` → `interrupted` após 15 s sem heartbeat → reinício = tentativa 2 → `done` |
| Recarregar depois que o Worker terminou | `done` + resultado lido do IndexedDB (nenhuma mensagem necessária) |
| Cancelar | `cancelled` em 258 ms |

**Bug achado só no navegador real e corrigido:** chamar `env.setInterval` como método dá "Illegal invocation".

## 21. Cancelamento e falhas

| Item | Estado |
|---|---|
| Cancelamento persistido | PROVADO (unitário + Chrome headless) |
| Cancelamento do motor E durante o passe do cs2parser | NOT TESTED (o passe é síncrono; no navegador seria cancelado com o Worker) |
| Demos corrompidas | 5/6 com o mesmo desfecho de B (`CorruptedDemoError`) |
| `bitflip64` | B gera um HOT; E falha fechado (`PARSER_FAILURE`). **FAIL** de equivalência no caminho de erro, sem dado inventado |

## 22. Recuperação

- **Interrupção:** o run sem heartbeat vira `interrupted`. Nunca é retomado em silêncio.
- **Reinício:** é uma nova tentativa com `attempt + 1`.
- **Multiaba:** só o dono escreve; a segunda aba não toma um run em execução (teste unitário).
- **Web Locks:** função `withRunLock` disponível, NOT TESTED.

## 23. Compatibilidade

| Ambiente | Estado |
|---|---|
| Node 22 (contêiner, 2 vCPU) | PROVADO (motor E) |
| GitHub Actions ubuntu-latest | PROVADO (unitários + digests) |
| Chrome 158 headless (ciclo de vida) | PROVADO |
| Chrome/Edge físicos | NOT TESTED |
| Firefox / Safari | NOT TESTED |
| VM, cgroup, limite de memória | NOT TESTED para o motor E (no 5.0, só o cs2parser cru) |

## 24. Segurança

| Item | Estado |
|---|---|
| Resultado do navegador tratado como não confiável | definido na arquitetura (validação V1/V2, híbrido §9); nada integrado |
| Integridade | contagens dos ganchos = scan, ou falha; valores fora da grade (ângulo, float quantizado) dão erro |
| Fechamento seguro | demo ilegível → erro em todas as chamadas |
| Dados privados | cache112 nunca saiu da máquina; o golden de cache112 não foi commitado; o golden público é só digest, com SteamIDs em hash |
| Cadeia de suprimentos | cs2parser fixado por lockfile (integridade npm); chunks internos fixados pelo nome |
| Regressão em produção | nenhuma (nada de produção alterado) |
| Identidade | as execuções E usam o arquivo de identidade do demoparser2 para a comparação. Um resultado real do motor E precisaria de identidade própria (HIPÓTESE de risco registrada no híbrido §6) |

## 25. Preparação para a arquitetura híbrida

`PARSER_LAB_5_1_HYBRID_ARCHITECTURE_PREPARATION.md` traz os 13 entregáveis:
- arquitetura, fluxo, estados;
- seleção, fallback, contratos;
- idempotência, recuperação, validação;
- migração, rollback, dependências, sequência.

Server Parser lido em `cd4cc8bb0e87`, sem alteração.

## 26. Testes executados

| Teste | Onde | Resultado |
|---|---|---|
| 14 unitários (regras do adaptador, GPF1, ciclo de vida) | contêiner + CI | PASS |
| Digest de 58/58 respostas (test60) | contêiner + CI run 49390130006 | PASS |
| Replay + diff célula a célula (test60, cache112) | contêiner | 57+1 / 53+1 |
| Cadeia completa EQUIVALENT | contêiner | 10 execuções + auditoria |
| Benchmarks B × E | contêiner | ver §15 |
| Demos corrompidas (6) | contêiner | 5 iguais, 1 FAIL |
| Ciclo de vida no Chrome headless (5 cenários) | contêiner | PASS |

## 27. Testes não executados

- Motor E no navegador (Chrome, Edge, Firefox, Safari).
- Testes físicos no notebook do usuário.
- Teto de memória do navegador.
- Prefetch adaptativo e Worker aninhado para E.
- `player_bullet_hit`.
- Mais de um PacketEntities por pacote.
- Mudança de PVS (tipo 1).
- Demo acima de 128 MiB no navegador.

## 28. Limitações

- O adaptador depende de detalhes internos do cs2parser 3.1.1. Atualizar exige refazer a equivalência.
- Roda só no Node.
- Usa mais memória que B.
- Hipóteses documentadas:
  - elemento escrito por último em array fixo;
  - escritas de criação ambíguas;
  - releitura de contêineres a cada 32 coletas;
  - ordem das props custom observada em 2 demos.

## 29. Riscos

| Risco | Mitigação |
|---|---|
| Mudança de comportamento do demoparser2 ou do cs2parser sem aviso | golden + digests na CI |
| Diferença rara no caminho de erro (`bitflip64`) | fallback ao servidor no desenho híbrido |
| Interpretar "EQUIVALENT em 2 demos" como universal | **proibido**; a matriz lista o que não está provado |

## 30. Recomendação final

**C — MANTER LAB 4.0** como motor do Browser Parser.

**Motivo:**
- o adaptador **reproduz o contrato** (Gate 2 PASS nas demos testadas);
- mas **não demonstra vantagem** (Gate 3 FAIL: mais lento no total e com mais memória);
- e não foi medido no navegador.

Pela regra da missão, "não confundir sucesso do benchmark bruto com aprovação do motor completo".

**O que fica aprovado como resultado de laboratório:**
- o adaptador e a prova de equivalência;
- o módulo de ciclo de vida, que é independente do motor e serve também ao Lab 4.0;
- a arquitetura híbrida documentada.

**Próxima sequência recomendada:**
1. Medir o Python oficial com o store do adaptador liberado (testar a hipótese dos ~10 s).
2. Chaves sujas no Proxy de escrita (coleta incremental).
3. Versão de navegador do adaptador e medição física em Chrome e Edge.
4. Só então reavaliar A/B.
5. Em paralelo, levar o módulo de ciclo de vida ao Lab 4.0, com teste físico longo no Edge.

## Gates

| Gate | Estado | Evidência / falta |
|---|---|---|
| 1 — Adaptador | **PASS** | 7 métodos; 90 props avaliadas (82/84 com coluna); eventos e ângulos tratados; sem divergência silenciosa (erros explícitos e contagens de integridade) |
| 2 — Equivalência (`CS2PRO_ADAPTER_EQUIVALENCE_GATE`) | **PASS em 2 demos / NOT VERIFIED em ancient329 (OOM)** | EQUIVALENT 0 diferenças em test60 e cache112, repetido; ressalvas no §14 |
| 3 — Performance | **FAIL** | B mais rápido no total; E com mais memória; E sem memória em ancient329, onde B passa; navegador NOT TESTED |
| 4 — Worker e recuperação | **PARTIAL** | persistência, reporte, recuperação e cancelamento testados (unitário + Chrome headless); Edge analisado; físico NOT TESTED |
| 5 — Segurança | **PASS** (laboratório) | resultado não confiável no desenho; fechamento seguro; integridade; sem dados privados; sem regressão |
| 6 — Preparação híbrida | **PASS** | documento com os 13 entregáveis; nenhuma integração |
| 7 — Isolamento | **PASS** | só caminhos do laboratório; #634/#635, `main`, produção, Lovable e extensão intactos (§4) |
