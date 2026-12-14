# CS2 PRO — Server Parser Optimization Lab 1.0 — Relatório final

Data: 2026-12-14. Branch `lab/server-parser-optimization-1-0`, Draft PR #635. Ambiente de medição: contêiner Linux com 2 vCPU e 7,8 GiB, Python 3.12.13, com o lock de produção.

Convenção: **comprovado** = medido aqui, com evidência reproduzível · **hipótese** = não medido · **falta evidência** = o que não foi possível provar.

## A. Resumo executivo

- **Comprovado:** o motor B produz o **mesmo arquivo de saída, byte a byte**, que o parser oficial (motor A, cópia exata de `4f7466ec`) em **28 de 28 demos reais** (60–474 MB). Foi comprovado três vezes; a última, com o código final após a revisão independente.
- **Comprovado (2 vCPU):** nas 8 demos com rodadas repetidas, o tempo cai **48% a 66%**, a CPU **53% a 69%** e o pico de memória do processo do parser **18% a 30%**. O throughput (MB/s) sobe **1,9× a 2,9×**.
- **Decisão: NÃO PROMOVIDO.** Faltam três critérios obrigatórios da Fase 14:
  - revisão humana do PR;
  - homologação do upload normal e da extensão Chrome com o motor B;
  - medição na configuração real (8 vCPU).
- **Produção:** `main`, Railway, Lovable e Supabase não foram alterados.

## B. Auditoria do motor original — `SERVER_PARSER_LAB_1_AUDIT.md`

- **Versão em produção:**
  - commit `4f7466ec`, deployment `c372485e`;
  - imagem `sha256:10ece680…`;
  - demoparser2 0.42.2, pandas 3.1.1, numpy 2.5.5.
- **Recursos:** 8 vCPU / 8 GB, 1 réplica, laço serial de 1 job.
- **Uso real:**
  - 28 jobs em 45 dias (mediana 36,2 s, máximo 106,8 s);
  - pico de memória de 4,82 GB em 7 dias.
- **Gargalo principal:** 46 chamadas `parse_event`, cada uma uma passada completa pela demo, que somam 53% do tempo.

## C–D. Pesquisa externa e projetos analisados — `SERVER_PARSER_LAB_1_RESEARCH.md`

- **Projetos analisados:**
  - demoparser, lido no código-fonte da tag v0.42.2;
  - demoinfocs-golang, demofile-net, cs2parser, clarity, awpy e CS2-Analayzer;
  - ferramentas de profiling;
  - CPython `json`, glibc malloc, PGMQ e preços do Railway.
- **Lição principal:** "uma passada, vários consumidores". O awpy faz exatamente isso: usa `parse_events` em lote.

## E–F. Otimizações identificadas e implementadas — `SERVER_PARSER_LAB_1_PYTHON_RUST_OPTIMIZATION.md`

| ID     | O que faz                                                         | Antes → depois (demo de 112 MB, etapa)        |
| ------ | ----------------------------------------------------------------- | --------------------------------------------- |
| B1/B1b | eventos simples numa passada (`parse_events`), com fallback exato | 21,46 s → 1,69 s                              |
| B2     | cobertura de campos numa passada                                  | 2,69 s → 1,30 s                               |
| B3     | escrita do resultado com o encoder C, em pedaços                  | 5,67 s → 1,36 s                               |
| B4     | hash forense em lotes                                             | −245 MiB no pico transitório                  |
| B5     | registros coluna a coluna, com strings compartilhadas             | 2,49 s → 1,40 s                               |
| B6     | números repetidos compartilhados                                  | −3,4% a −6,8% de pico; +0,9% a +8,2% de tempo |

Avaliado e **não adotado**:

- **`MALLOC_ARENA_MAX`:** −6%, e exigiria configuração nova no Railway.
- **Streaming do parse:** não aplicável, porque o demoparser2 faz mmap da demo.
- **Fork ou recompilação do Rust:** proibido pela missão.

## G–K. Motor A × Motor B — `SERVER_PARSER_LAB_1_BENCHMARKS.md`

Benchmark repetido (aquecimento + 5 rodadas até 306 MB, aquecimento + 3 rodadas acima). Medianas:

| Demo          | MB    | Tempo A → B (s)     | CPU A → B (s) | Pico A → B (MiB)     | MB/s A → B  |
| ------------- | ----- | ------------------- | ------------- | -------------------- | ----------- |
| public-test60 | 60,6  | 26,9 → 14,1 (−48%)  | 36,1 → 16,8   | 1.028 → 721 (−30%)   | 2,25 → 4,29 |
| D01           | 112,2 | 39,8 → 13,5 (−66%)  | 61,3 → 18,9   | 1.391 → 994 (−29%)   | 2,82 → 8,30 |
| D05           | 191,5 | 70,3 → 28,4 (−60%)  | 107,0 → 37,9  | 1.995 → 1.635 (−18%) | 2,72 → 6,74 |
| D11           | 247,8 | 90,8 → 35,5 (−61%)  | 137,6 → 48,1  | 2.549 → 2.085 (−18%) | 2,73 → 6,97 |
| D17           | 305,7 | 120,0 → 46,8 (−61%) | 186,1 → 64,1  | 3.208 → 2.509 (−22%) | 2,55 → 6,53 |
| D23           | 382,0 | 125,5 → 54,5 (−57%) | 186,0 → 73,7  | 4.069 → 3.079 (−24%) | 3,04 → 7,01 |
| D26           | 415,8 | 142,7 → 60,7 (−57%) | 209,7 → 82,3  | 4.492 → 3.466 (−23%) | 2,91 → 6,85 |
| D27           | 473,7 | 178,1 → 72,8 (−59%) | 254,0 → 95,5  | 6.025 → 4.620 (−23%) | 2,66 → 6,51 |

- **Rodada final intercalada** (ordem alternada e horário registrado, código final, 3 demos): tempo −50% a −66%, pico −18% a −28%.
- **Outras 20 demos (execução única):** tempo −55% a −65%; pico −13% a −35%.
  - A única demo abaixo de 15% (D09, −13,2%) foi medida de novo com rodadas e deu −21,5%.
- **Taxa de sucesso:** 100%.

**Metas da missão:**

- −15% de tempo e −15% de memória: **cumpridas** em todas as demos com rodadas.
- 25% de memória: só nas duas menores.

**Hipótese (não medida):** as razões A × B se mantêm em 8 vCPU. Os valores absolutos de produção serão diferentes.

## L. Concorrência — `SERVER_PARSER_LAB_1_CONCURRENCY.md`

| Medição em 2 vCPU           | Resultado                                                   |
| --------------------------- | ----------------------------------------------------------- |
| 2 jobs simultâneos          | throughput +24% a +44%                                      |
| 4 jobs simultâneos          | nenhum ganho adicional                                      |
| Memória                     | cresce linearmente com o número de jobs                     |
| B com 1 job, demo de 112 MB | 273 demos/h com 983 MiB (A com 4 jobs: 116/h com 5.387 MiB) |
| Saídas                      | idênticas em todos os níveis                                |

**Recomendação (hipótese):** manter 1 job por réplica. A concorrência não muda nesta missão.

## M. Demos acima de 400 MB

- D26 (415,8 MB) e D27 (473,7 MB): equivalentes byte a byte.
- Picos de memória, A → B:
  - D26: 4,49 → 3,47 GB;
  - D27: 6,03 → 4,62 GB.
- Para virem do computador do dono, foram divididas em partes de 240 MB e remontadas com o SHA-256 conferido.
- **Atenção:** em A, a demo de 474 MB chega a 6,0 GB só no processo do parser, perto do limite de 8 GB de produção.

## N–O. Upload normal e extensão Chrome — `SERVER_PARSER_LAB_1_INGESTION.md`

- **Não alterados.** O motor B muda só o processo filho do parser, e a saída é idêntica.
- **Falta evidência:** um teste ponta a ponta com o motor B implantado. É um dos motivos para não promover.

## P. Filas — `SERVER_PARSER_LAB_1_QUEUE_THROUGHPUT.md`

- A PGMQ e a ponte não foram alteradas.
- Com o volume atual (menos de 1 job por hora), o poll de 5 s não é gargalo.
- B multiplica por ~2,5× o throughput máximo de uma réplica serial (hipótese para 8 vCPU).

## Q. Custo estimado (preços de tabela do Railway: US$ 0,000463/vCPU-min e US$ 0,000231/GB-min)

**Fórmula:** CPU-segundos × preço + (pico em GB × parede) × preço.

- É um teto para a memória, só do processo do parser.
- **Não é valor de cobrança.**

| Demo                                             | US$ por demo A → B | US$ por 100 A → B | US$ por 1.000 A → B |
| ------------------------------------------------ | ------------------ | ----------------- | ------------------- |
| D01 (112 MB)                                     | 0,00070 → 0,00020  | 0,070 → 0,020     | 0,70 → 0,20         |
| D11 (248 MB, perto da média de produção, 266 MB) | 0,00200 → 0,00067  | 0,200 → 0,067     | 2,00 → 0,67         |
| D27 (474 MB)                                     | 0,00629 → 0,00209  | 0,629 → 0,209     | 6,29 → 2,09         |

- **Redução:** ~66% a 71% por demo nas três demos da tabela (56% na test60).
- Em produção, o custo dominante é o serviço ocioso, que não muda.
- Nenhum custo novo foi criado: sem deploy, sem réplica, sem plano.

## R. CI

Draft PR #635, commit `d7cb7a4d`:

- **com sucesso:** CS2 parser tests, Contract-sensitive parser tests, Web tests/lint/build;
- **em andamento na última conferência:** o job manual `F553 R11.2 EXECUTION`.

> **Atualização (Lab 1.1, 2026-12-14).** O registro acima é o histórico do commit `d7cb7a4d` e fica preservado.
>
> No commit final **`6b59c67e`** (head do #635), as **5 de 5 verificações concluíram com SUCCESS**, no workflow run [`49205248305`](https://github.com/GameProAcademy/cs2-pro-hub/actions/runs/49205248305):
>
> - Main required gates (job `151384448075`);
> - CS2 parser tests (`151371900621`);
> - Contract-sensitive parser tests (`151371899859`);
> - F553 R11.2 EXECUTION (`151371899820`);
> - Web tests / lint / build (`151371899695`).
>
> No `d7cb7a4d`, a F553 também concluiu com SUCCESS depois da conferência registrada acima.

O commit final com as correções da revisão é conferido na seção T. A CI pública não roda as demos do dono (proibido enviá-las). A equivalência está nos documentos e nos resultados locais.

## S. Revisão independente

Feita por um agente separado, que não produziu o trabalho. **Veredito: APPROVE WITH FIXES.**

| Achado                                                                                                                            | Severidade | Situação                                                                                                                |
| --------------------------------------------------------------------------------------------------------------------------------- | ---------- | ----------------------------------------------------------------------------------------------------------------------- |
| Erro em `_records` sobre frame do lote encerraria o parse em B (A o registra só para o evento)                                    | MAJOR      | **corrigido.** `try` + caminho de A. Prova: `records_error_check.py`, saída igual a A                                   |
| Build de produção pode trazer outra versão de pandas/numpy (Dockerfile sem o lock)                                                | MAJOR      | **corrigido.** Trava de versões: fora de 0.42.2 / 3.1.1 / 2.5.5, B usa os caminhos de A. Prova: `version_gate_check.py` |
| Rodadas finais de A e B não intercaladas; A sempre primeiro                                                                       | MINOR      | **corrigido.** Rodada intercalada, ordem alternada, horário registrado (BENCHMARKS §5)                                  |
| Verificação sombra podia ser engolida por `except Exception`; frames do lote não conferidos                                       | MINOR      | **corrigido.** `ShadowMismatch` (SystemExit) e `LAB_VERIFY_BATCH`: 174 frames conferidos                                |
| Documentos citavam `BENCHMARKS.md` inexistente                                                                                    | MINOR      | **corrigido** (documento criado)                                                                                        |
| Razão CPU/parede de B descrita como igual à de A                                                                                  | MINOR      | **corrigido** (1,33–1,55 vs 1,19–1,41)                                                                                  |
| Resiliência não exercitava o código novo de B                                                                                     | MINOR      | **corrigido.** `test_prefetch_faults.py` (8/8), `fallback_check`, `records_error_check`                                 |
| `run_engine` lia stderr por pipe depois do `wait4` (risco de travar); a concorrência com a mesma demo compartilha páginas do mmap | MINOR      | **corrigido** (arquivo temporário) / **documentado**                                                                    |
| Linha escrita à mão para a demo de 474 MB                                                                                         | MINOR      | **corrigido.** Registro completo na rodada final                                                                        |
| B6 custa tempo; diferenças sob limites de recursos; mensagens de erro raras                                                       | NOTE       | **documentado**                                                                                                         |

**Depois das correções:**

- equivalência refeita com o código final: 28/28;
- testes unitários: stream 200/200, digest 47/47, registros 300/300 (o teste de mutação detecta o erro), lote 8/8.

## T. GitHub

| Item                                | Estado                                                                                                         |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Draft PR                            | #635 (`lab/server-parser-optimization-1-0` → `main`). **Não fazer merge**                                      |
| Arquivos alterados                  | só `lab/server-parser/**` e `docs/server-parser/**`, mais o checkpoint de continuidade                         |
| `services/cs2-demo-parser` e `main` | intocados                                                                                                      |
| Repositório                         | **público**. Por isso os nomes das demos do dono viraram D01–D27; a correspondência ficou só no ambiente local |

## U. Railway

- Nenhum deploy, variável ou configuração alterado.
- O serviço de laboratório (`cs2-pro-parser-lab`) não foi usado nem alterado.
- Motivo: rodar lá exigiria enviar as demos do dono a um serviço externo (proibido) e gerar custo.

## V. Estado da produção

- **Serviço:** `cs2-demo-parser`, deployment `c372485e` (commit `4f7466ec`).
- **Recursos:** 8 vCPU / 8 GB, 1 réplica.
- **Alterações:** nenhuma.

## W. Rollback

- **Não aplicável:** nada foi promovido.
- **Para uma promoção futura:**
  - imagem anterior `sha256:10ece680…`, deployment `c372485e`, commit `4f7466ec`, lock de 30 pacotes (PR #619);
  - a restauração ainda precisa ser exercitada (`SERVER_PARSER_LAB_1_PRODUCTION_PROMOTION.md`).

## X. Pendências

1. **Dono:** revisar o Draft PR #635.
2. **Dono:** decidir se autoriza a homologação do motor B. Isso significa um serviço de laboratório com 8 vCPU / 8 GB (custo temporário), o upload normal e a extensão Chrome apontando para ele, e a comparação de HOT/RAW com A.
3. **Engenharia, após autorização:**
   - levar B para `services/cs2-demo-parser` com a prova de paridade de código implantado (`AGENTS.md`);
   - exercitar o rollback;
   - deploy gradual.
4. **Dono:** apagar a pasta temporária `Downloads\_cs2pro_server_parser_lab_tmp\` no computador. Ela tem as partes das 2 demos acima de 400 MB e não foi apagada porque apagar exige a permissão do dono.
5. **Candidato a missão futura (fora do escopo):** o processo pai faz `json.loads` do resultado inteiro (734 MB de JSON na demo de 474 MB). Esse pico não foi medido e não foi alterado.
