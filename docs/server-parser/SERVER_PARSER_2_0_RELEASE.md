# CS2 PRO — Server Parser 2.0 (motor B no parser oficial)

**Missão:** Server Parser 2.0 (autorização do dono, 2026-12-14). **PR de integração:** #636. **Laboratório:** #635 (Lab 1.0/1.1).

**Procedimento de release:** o R5.8.x de `docs/WORKER_DEPLOYMENT_RUNBOOK.md`:
1. merge sem deploy;
2. variáveis com deploy pulado;
3. um único deployment;
4. re-pin;
5. valores do app;
6. attestation;
7. validação.

## 1. Arquitetura (inalterada)

`.dem` → upload TUS → Storage privado → job → PGMQ → worker Railway (`cs2-demo-parser`, 1 réplica, 8 vCPU / 8 GB) → processo filho isolado (demoparser2) → RAW em chunks → HOT → app (CANONICAL, Metrics Engine) → dashboard.

Nenhum componente foi trocado. O motor B muda só o código **dentro** do filho e a gravação do RAW no pai. Não mudam:
- contratos;
- formatos;
- `adapter.py`, `worker.py`, `settings.py`;
- a fila;
- a ponte.

## 2. O que entra em produção

| Otimização | Arquivo | O que faz | Prova de equivalência |
| --- | --- | --- | --- |
| B1 | `parser.py` | eventos simples em lote (`parse_events`); erro comum → caminho original evento a evento; falha de processo propaga | 28/28 demos; testes de falha |
| B2 | `raw_evidence.py` | cobertura de campos e faixa de ticks em uma passagem | 28/28; teste contra o `raw_evidence.py` de 4f7466ec |
| B3 | `parser_child.py` | escrita do resultado em blocos com o encoder C | 28/28; teste contra `json.dump` |
| B4 | `forensic_audit.py`, `raw_evidence.py` | SHA-256 forense em streaming | 28/28; teste contra o digest original |
| B5/B6 | `parser.py` | registros coluna a coluna, strings e números iguais compartilhados | 28/28; teste contra `to_dict` |
| P1 | `raw_artifact.py` | não comprime de novo cada linha abaixo do teto provado do zlib | 28/28 (RAW, chunks, manifesto, raiz); teste do teto |
| P4 | `raw_artifact.py` | registro plano serializado direto | 28/28; teste contra o `raw_artifact.py` de 4f7466ec (inclui aninhamento até 6.000 níveis) |
| Lock | `Dockerfile`, `requirements.lock.txt` | 30 distribuições com sha256, base por digest, verificação do ambiente instalado | lock = conjunto do build de produção `c372485e` (PR #619) |

**Trava de versões:** B1/B5/B6 só ligam com demoparser2 0.42.2, pandas 3.1.1 e numpy 2.5.5. Com qualquer outra versão, o código volta ao caminho original. O lock garante essas versões.

**Rejeitado:** P5 (transporte ASCII filho→pai). Reduz 17–20% a memória do pai com HOT/RAW idênticos em 28/28, mas diverge no caminho de erro com surrogate isolado: A falha e P5 seguiria. Fica fora até essa divergência ser resolvida e provada.

## 3. Build reproduzível

Base: `python:3.12-slim@sha256:191083cd…51b4b` (Python 3.12.16).

O `pip install --no-cache-dir --no-deps --require-hashes -r requirements.lock.txt` é seguido de `pip check` e de uma verificação que falha o build se:
- faltar uma distribuição;
- sobrar uma distribuição;
- uma versão divergir do lock;
- `requirements.txt` fixar algo diferente do lock.

**Testes negativos locais:**
- pandas 3.1.2 no lock → falha em `pandas`;
- pacote extra → falha;
- ambiente vazio → falha.

**CI com o mesmo lock:** suítes do parser, F553 (agora em CPython 3.12) e queue probe.

**Achado:** antes deste PR, o F553 rodava o worker em Python 3.14 do runner ubuntu-26.04, com versões resolvidas na hora.

## 4. Revisão independente (agente separado, sem ver o desenvolvimento)

| Achado | Severidade | Tratamento |
| --- | --- | --- |
| `docs/reference/parser_field_catalog.json` fixa o blob de `raw_evidence.py`; gate "Release governance tests" vermelho | MAJOR (CI) | regenerado; só `source_blob` e `digest` mudam, nenhum campo muda de classe |
| B2 converte todos os ticks antes; tick > 1e308 dá `OverflowError` onde o original não dava | MINOR | inalcançável (ticks do demoparser2 são int32); documentado no teste |
| B3: dado circular dá `RecursionError` em vez de `ValueError`; aninhamento máximo 992 → 990/991 | MINOR | as duas viram `INVALID_OUTPUT`; saída do parser não é circular nem tão profunda |
| B2 e o fallback de B1 sem teste que pegue regressão | MINOR | B2: teste novo (mutantes pegos); fallback B1: provado no laboratório (`records_error_check.py`), sem teste unitário no worker |
| docstrings citam ferramentas do laboratório | MINOR | mantido para não alterar os arquivos homologados |

O revisor também comparou 3 demos reais ponta a ponta (bytes idênticos, parse −62% a −67%) e conferiu os 30 hashes do lock contra o PyPI.

## 5. Revisão do parser e partidas antigas

A nova revisão é `git:<commit de merge do #636>`:
- **Partidas antigas** continuam com `parser_revision = git:4f7466ec…`. Nada é apagado nem reprocessado automaticamente.
- **`parserUpgradeRequired`** passa a indicar que foram processadas por uma versão anterior. Um reprocessamento pedido pelo jogador vira uma tentativa nova (upload, job e RAW novos), sem apagar a antiga. É o comportamento D24 das releases R5.8.16 → R5.8.32.
- **Conteúdo:** como B produz bytes idênticos, uma partida antiga reprocessada teria o mesmo conteúdo. Só a revisão registrada muda.


## 6. Homologação final (código final, lock final, 8 vCPU / 8 GB, região sfo)

**Serviço de laboratório `parser-homolog`, janela 2, 2026-12-14 15:54–19:25 UTC:**
- imagem do lab em `cd4cc8bb`; motor B idêntico byte a byte aos 24 arquivos do #636;
- mesma base e mesmo lock;
- runtime observado: Python 3.12.16, fingerprint `0f6d6949…` (30 pacotes).

**Demos:** a pública e as privadas D01, D11, D23, D26 e D27, que o dono autorizou só para esse serviço. O SHA-256 foi conferido no envio, e as demos foram apagadas no fim (`removed_files=12`, `left=[]`).

**Medição:** job completo do worker, com filho, pai (leitura, `json.loads`, HOT) e gravação do RAW com upload simulado. A e B rodam alternados; a tabela traz a mediana das rodadas medidas, sem a de aquecimento.

| Demo | MB | Motor | n | Job mediana (s) | mín–máx (s) | CPU filho (s) | CPU pai (s) | Pico filho (MiB) | Pico pai (MiB) | Falhas |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| public-test60 | 60.6 | A | 5 | 50.1 | 48.5–59.2 | 56.4 | 14.1 | 1047 | 499 | 0 |
| public-test60 | 60.6 | B | 5 | 33.3 | 28.5–43.1 | 27.1 | 11.6 | 775 | 499 | 0 |
| D01 | 112.2 | A | 3 | 57.0 | 54.4–57.7 | 92.2 | 16.9 | 1356 | 616 | 0 |
| D01 | 112.2 | B | 3 | 29.4 | 28.8–30.1 | 29.2 | 13.8 | 1033 | 615 | 0 |
| D11 | 247.8 | A | 3 | 133.2 | 120.1–157.3 | 206.8 | 35.4 | 2597 | 1254 | 0 |
| D11 | 247.8 | B | 3 | 67.2 | 67.1–69.4 | 67.6 | 27.8 | 2134 | 1253 | 0 |
| D23 | 382.0 | A | 2 | 205.4 | 193.5–217.2 | 274.2 | 63.1 | 3958 | 2088 | 0 |
| D23 | 382.0 | B | 2 | 118.2 | 111.3–125.1 | 109.3 | 49.0 | 3123 | 2088 | 0 |
| D26 | 415.8 | A | 2 | 242.0 | 236.3–247.7 | 321.0 | 75.0 | 4521 | 2488 | 0 |
| D26 | 415.8 | B | 2 | 130.2 | 128.2–132.2 | 118.5 | 56.7 | 3562 | 2488 | 0 |
| D27 | 473.7 | A | 2 | 331.6 | 326.7–336.5 | 389.8 | 109.4 | 6069 | 3580 | 0 |
| D27 | 473.7 | B | 2 | 172.1 | 165.5–178.7 | 138.2 | 79.7 | 4664 | 3579 | 0 |

| Demo | Job B vs A (mediana) | Saídas do filho, HOT, chunks e raiz RAW idênticos em todas as execuções de A e B (aquecimento incluído) |
| --- | --- | --- |
| public-test60 | -33.5% | sim (12 execuções) |
| D01 | -48.5% | sim (8 execuções) |
| D11 | -49.6% | sim (8 execuções) |
| D23 | -42.4% | sim (6 execuções) |
| D26 | -46.2% | sim (6 execuções) |
| D27 | -48.1% | sim (6 execuções) |

**Equivalência:**
- 46/46 execuções;
- uma única tupla (saída do filho, HOT, chunks RAW, raiz RAW) por demo, igual entre A e B;
- igual também à homologação H-2 da manhã.

**Falhas:** 12/12 cenários com o mesmo desfecho em A e B:
- válida;
- vazia;
- só o magic;
- aleatória;
- zip;
- truncada a 50%;
- cauda truncada;
- 64 bit flips;
- limite de memória de 300 MiB;
- timeout de 3 s;
- filho morto;
- repetição.

## 7. Capacidade e concorrência adotada

Concorrência no mesmo contêiner (8 vCPU / 8 GB, processos independentes):

| Cenário | B | A |
| --- | --- | --- |
| Pública × 1 / 2 / 4 / 8 jobs | 140 / 259 / 473 / 704 demos/h; soma dos picos com 8 jobs: 6.197 MiB | 87 / 137 / 214 / 394 demos/h; com 8 jobs: 8.350 MiB |
| D23 × 2 | 107 demos/h; 6.270 MiB; ok | 46 demos/h; 7.787 MiB; ok |
| D27 × 2 | **falhou** (`all_ok=false`; picos de 4.403 + 4.168 MiB, mais o pai de ~3,6 GB por job) | não executado |

**Decisão: 1 job por réplica**, como hoje.
- **Por que não 2:** demos grandes ultrapassam 8 GB, porque o pai mantém até ~3,6 GB por job (D27) e o worker é um único processo com laço serial. Dois jobs grandes no mesmo contêiner perderiam os dois.
- **O que ganha mesmo assim:** cada job fica ~45% mais curto, então a espera na fila também cai, sem custo nem risco novo.
- **Quando revisitar:** 2 jobs só com admissão por tamanho de demo e com o P5 (pai −17 a −20%), numa missão própria.

**Linha de base da produção (motor A, `demo_jobs`, jobs recentes):**
- execução de 110–249 s para demos de 177–386 MiB;
- até 18 min de espera quando três demos chegam juntas.

## 8. Release em produção (2026-12-14, UTC)

| Etapa | Evidência |
| --- | --- |
| Fila ociosa | 0 jobs ativos; último job 2026-12-08 |
| Merge #636 sem deploy | merge `d8d76880`; freeze `.release-freeze-r5-8-17` e fonte fixada: nenhum build |
| Variáveis | `PARSER_REVISION`/`PARSER_BUILD_REVISION` = `git:d8d76880…`, com deploy pulado |
| Fonte alinhada | `connect-service-source` para `d8d76880`; o deploy `bf5ddb56` foi SKIPPED pelo freeze |
| Build único | deploy `6f08f497`, SUCCESS às 18:07Z; imagem `sha256:7587c583…`; log com `lock verified: 30 distributions` |
| `/version`, os dois hosts | demoparser2 0.42.2; revision = semantic = build = `git:d8d76880…`; `embedded` true; `declared_revision_matches` true |
| Identidade do app | 3 valores sobrescritos no lugar e publicados (Lovable `3223f17d`); `/api/public/parser-attestation-runtime` com `source=env` e bridge `enforced`, nos dois hosts. Janela entre o deploy e a publicação: ~12 min, com a fila ociosa |
| Re-pin R5.8.33 (#637) | dry run OK; disposable DB (fila) PASS; arquivo commitado aplicado verbatim; recorder `fe6ac663`; assertion `3dbe4241`; app publicado (`c8c9da95`) |
| Attestation | workflow `49401075617` success; proveniência `502deffb` VERIFIED (deploy `6f08f497`, `d8d76880`, blobs `56eabe88`/`cdf8df73`) |

## 9. Teste ponta a ponta no fluxo real

Conta `teste@gamepro.academy`. O dono enviou as demos e escolheu o nick.

| Demo | Resultado |
| --- | --- |
| demo nova do dono (`8422d4c2`, 323 MiB) | **processada pelo parser novo** (`parser_revision git:d8d76880…`); detalhes abaixo |
| D01 (`e138db3b`, 107 MiB; autorizada pelo dono) | `blocked_raw_audit` (`raw_artifact_audit:blocked`); detalhes abaixo |

**Demo nova (`8422d4c2`):**
- **Fila e execução:** tentativa 1, espera de 4 s na fila, execução de 166 s.
- **RAW:** 94 chunks, todos verificados, auditoria aprovada.
- **Admissão:** v3 `LIMITED`, com as mesmas limitações L01–L04 de todas as demos desde novembro.
- **CANONICAL** `completed` (de_ancient, 29 rounds), com:
  - 10 participantes;
  - `match_metrics` 1;
  - `match_features` 1;
  - `round_players` 290.
- **Resultado da partida:** nulo (L04, anterior a esta release).

**D01 (`e138db3b`):**
- **RAW gravado completo:** 32 chunks verificados, 2.911.852 B, raiz `33a680b7…`.
- **Idêntico ao do motor A:** são os mesmos números da homologação do motor A para D01.
- **Comportamento anterior:** a auditoria bloqueia o artefato que A produziria igual. O mesmo motivo aparece em jobs de A de 16/09, 14/10, 03/11 e 13/11.
- **Conclusão:** não é regressão do parser; não houve rollback. Fica como pendência à parte.

**Histórico intacto.** Contagem e md5 antes (20:35Z) e depois, sem a partida e os jobs novos:

| Tabela | Linhas | md5 antes = depois |
| --- | --- | --- |
| `matches` | 25 | `c8601f88…` |
| `match_metrics` | 26 | `f7277a29…` |
| `match_rounds` | 524 | `c36deeaa…` |
| `match_participants` | 250 | `c9938967…` |
| `match_features` | 26 | `db2cde31…` |
| `round_players` | 4.989 | `49ddc362…` |
| `demo_jobs` | 67 | `b0156923…` |

Nenhuma partida foi reprocessada e não houve duplicidade.

**Extensão Chrome:** BLOCKED. O dono tem a extensão ativa e atualizada, mas nenhuma demo disponível nas contas para importar.
- Compatibilidade por construção: a extensão entrega o arquivo à página, que usa o mesmo `submitDemo`. Não chama o parser.
- Nenhum arquivo da extensão nem do upload mudou.

## 10. Monitoramento pós-deploy

**Railway, 5 h:**
- CPU: pico 0,85 vCPU, média 0,015;
- memória: pico 1,64 GB (limite 8 GB), em repouso 0,28 GB;
- nenhum erro do worker desde o deploy (os 401 em `/v1/parse` são varreduras externas sem token, anteriores à release);
- `/health` 200.

**Tráfego real:** 2 jobs, um processado e um com bloqueio pré-existente.

**Desempenho em produção:** NÃO comprovado por tráfego real.
- Houve um job só, de uma demo diferente das da linha de base. O tempo do job inclui download, upload do RAW e processamento no app.
- A medida controlada (mesma demo, mesmo hardware, A × B alternados) é a homologação da §6.

## 11. Rollback

**Ensaio em produção** (autorizado pelo dono, fila ociosa):
- redeploy do build `c372485e` → `817be936` servindo `4f7466ec` em ~1 min, sem build;
- volta ao build `6f08f497` → `5808f41e` servindo `d8d76880`.

**Achado:** o redeploy mantém as variáveis atuais, por isso `declared_revision_matches` ficou false durante o ensaio.

**Procedimento real de rollback:**
1. Redeploy do build `c372485e`.
2. `PARSER_REVISION` e `PARSER_BUILD_REVISION` = `git:4f7466ec…`.
3. Os 3 valores do app de volta a `4f7466ec…` e publicação.
4. `docs/reference/r5_8_34/rollback.sql`, depois `docs/reference/r5_8_33/rollback.sql`. Os dois foram testados em banco descartável pela sonda da fila.
5. Attestation.

**Consequência do ensaio:** o deployment servidor ganhou um id novo. Por isso houve o re-pin R5.8.34 (#639), só do deployment:
- dry run OK e sonda PASS;
- recorder `dc84c457`, assertion `15c15e43`;
- app publicado (`70f225ed`);
- attestation `496f75a2` VERIFIED para `5808f41e`.

A primeira attestation (`49408576631`) recusou com `PINNED_IDENTITY_MISMATCH`, porque rodou antes de a publicação do app terminar. A segunda (`49409217460`), depois da publicação, passou.

## 12. Pesquisa de alternativas (resumo)

| Alternativa | Avaliação para o nosso caso |
| --- | --- |
| demoparser2 | 0.42.2 (12/11/2026) continua a última versão no PyPI; já estamos nela |
| demoinfocs-golang (Go), demofile-net (C#), Clarity (Java), source2-demo (Rust) | rápidos no parse em si, mas exigiriam reescrever o contrato inteiro: campos, RAW, HOT, auditoria forense, capacidades, atestação que fixa o demoparser2. Não há como medir com os mesmos resultados sem essa reescrita; não é benefício demonstrável para esta implantação. Ficam como estudo futuro |
| Paralelismo / concorrência por réplica | medido: 2 jobs de demo grande estouram 8 GB; fica 1 job por réplica |
| JSON / encoder / compressão / digest | já otimizados (B3, B4, P1/P4) |
| Memória do pai (P5) | testado e rejeitado (caminho de erro com surrogate) |
| Ainda viáveis (missão própria) | P5 corrigido; admissão por tamanho para 2 jobs; reduzir a materialização JSON pai/filho (o pai mantém até ~3,6 GB na D27) |

## 13. Critérios da missão

| # | Critério | Estado | Evidência / o que falta |
| --- | --- | --- | --- |
| 1 | Motor B integrado ao parser oficial | PASS | #636, merge `d8d76880`; 5 arquivos = `engine_b` do lab |
| 2 | Otimizações seguras em produção | PASS | B1–B6, P1, P4 em `5808f41e`; P5 fora |
| 3 | Dependências fixadas | PASS | lock de 30 pacotes com sha256; build de produção com `lock verified: 30` |
| 4 | Build reproduzível | PASS | base por digest; verificação do conjunto exato; testes negativos; CI com o mesmo lock |
| 5 | CI obrigatório | PASS | #636, #637 e #639 com todos os checks verdes |
| 6 | Revisão técnica | PASS | revisor independente; MAJOR de CI corrigido; MINORs documentados (§4) |
| 7 | Equivalência | PASS | 28/28 (lab), 46/46 (8 vCPU, código final), D01 em produção com raiz RAW = motor A |
| 8 | Worker com a imagem correta | PASS | `/version` nos dois hosts; attestation `496f75a2` |
| 9 | PGMQ real | PASS | job `8422d4c2` pela fila de produção; "Queue recovery end to end" (worker, ponte e storage reais em banco descartável) |
| 10 | Upload normal | PASS | 2 uploads do dono na conta de teste |
| 11 | Extensão Chrome | BLOCKED | sem demo nas contas do dono; interface inalterada |
| 12 | RAW/HOT/CANONICAL íntegros | PASS | job novo: 94 chunks verificados, CANONICAL `completed`. D01: RAW íntegro, bloqueio de auditoria pré-existente |
| 13 | Metrics Engine | PASS | `match_metrics`, `match_features` e `round_players` gerados; histórico com md5 inalterado |
| 14 | Dashboard | PARTIAL | o dono viu o fluxo de etapas; a tela da partida na conta de teste não foi conferida por mim |
| 15 | Recuperação e retry | PARTIAL | recuperação, reentrega e cancelamento provados em banco descartável (CI) e no lab; sem falha real em produção para observar |
| 16 | Rollback comprovado | PASS | ensaio em produção (§11), mais `rollback.sql` testado em banco descartável |
| 17 | Monitoramento pós-deploy | PARTIAL | ~5 h e 2 jobs reais; volume baixo; desempenho em produção não comprovado por tráfego |
| 18 | Serviço e volume temporários excluídos | BLOCKED | o prompt de aprovação do Railway voltou "cancelled" duas vezes; demos já apagadas; serviço parado |
| 19 | Sem falhas críticas pendentes | PASS | nenhuma regressão encontrada |
| 20 | Todos os usuários no parser novo | PASS | único worker de produção = `d8d76880` |

## 14. Custos

- **Railway, período de 16/11 a 16/12:** uso de US$ 2,81 (era US$ 2,58 antes da homologação final; +US$ 0,23 no dia, incluindo a homologação final de ~3,5 h e a produção).
- **Fatura:** US$ 5,00, inalterada (o uso está dentro do incluído no plano Hobby).
- Nenhum plano ou recurso pago novo.

## 15. Pendências

1. Excluir `parser-homolog` e o volume `parser-homolog-data` (projeto `cs2-pro-parser-lab`). Precisa da aprovação do prompt do Railway ou de ação no painel.
2. Investigar à parte o bloqueio `raw_artifact_audit:blocked` da D01. É anterior a esta release: o mesmo RAW sai do motor A.
3. Validar a extensão Chrome quando houver uma demo disponível numa conta.
4. Acompanhar o tempo dos jobs reais contra a linha de base do motor A (§7) à medida que o tráfego vier.
5. Missão futura: P5 corrigido e admissão por tamanho para 2 jobs por réplica.
