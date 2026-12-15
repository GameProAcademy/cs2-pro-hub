# Checkpoint — HYBRID PARSER INTEGRATION 1.0

Atualizado: 2026-12-14. Branch `feat/hybrid-parser-integration-1-0`. Relatório: `docs/hybrid-parser/HYBRID_PARSER_FINAL_REPORT.md`.

| Item         | Valor                                                                                                                                              |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Política     | shadow permanente; servidor é a única autoridade (decisão do dono, 2026-12-14)                                                                     |
| Entregue     | normalizador 1.0 (FACEIT/GC/Steam), router/contrato puro, 8 docs                                                                                   |
| Railway      | inalterado (`5808f41e`)                                                                                                                            |
| Banco        | sem migration                                                                                                                                      |
| Não repetir  | auditoria Fase 0; pergunta de política (já respondida)                                                                                             |
| Merge        | #642 → `main` `d02972431a44` (CI verde em `f8aeb875`)                                                                                              |
| Publicação   | Lovable `9228edf3` iniciada; conferir no app publicado                                                                                             |
| Próxima ação | Dono: decidir as pendências 1, 2 e 5 do relatório (regra do POC, hospedagem dos assets, telemetria). Testar uma importação real de FACEIT/GC/Steam |

## Normalizer 1.1 (hardening) — 2026-12-15

| Item        | Valor                                                                                                                                        |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Branch / PR | `hardening/normalizer-1-1` → #644 mesclado em `main` `ea1d1cafc02f` (CI verde, incluindo F553)                                               |
| Publicação  | Lovable `75ee3219` servindo em gamepro.network; Workers publicados validados com fixtures SIMULATED                                          |
| Entregue    | XXH64 por frame zstd + walker RFC 8878; cancelamento real (Workers terminados e cedendo tarefa, leitor gzip cancelado); `containerIntegrity` |
| Relatório   | `docs/hybrid-parser/NORMALIZER_1_1_HARDENING_REPORT.md`                                                                                      |
| Inalterados | Server Parser 2.0, extensão, Browser Parser, shadow, banco, Railway                                                                          |
| Pendente    | demo FACEIT real (checksum presente?), Edge/Chrome físicos                                                                                   |

## Normalizer 1.1.1 (revisão) — 2026-12-15

| Item      | Valor                                                                                                                |
| --------- | -------------------------------------------------------------------------------------------------------------------- |
| Branch    | `hardening/normalizer-1-1-1` (base `3424de4fc4eb`)                                                                   |
| Entregue  | varredura zstd cancelável; excedente limitado a 4 MiB + 1 bloco; pré-recusa por cabeçalho; saída em buffers de 1 MiB |
| Relatório | `docs/hybrid-parser/NORMALIZER_1_1_1_REVIEW_REPORT.md`                                                               |
| Produção  | não alterada; segue `75ee3219` (1.1) até a revisão do PR                                                             |

## Normalizer 1.1.2 — release readiness (PR #646) — 2026-12-15

| Item           | Valor                                                                                                                                  |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Estado inicial | main `3424de4f`; PR #646 head `c3901bf3`, checks verdes; produção `75ee3219` (1.1)                                                     |
| Entregue       | versão 1.1.2; 5 categorias de erro; Worker "started"; limites de janela/trabalho do zstd; harness físico; CLI privada para demos reais |
| Relatório      | `docs/hybrid-parser/NORMALIZER_1_1_2_RELEASE_READINESS.md`                                                                             |
| Produção       | inalterada; merge/publicação dependem de autorização separada                                                                          |

## Normalizer 1.1.2 — produção — 2026-12-15

| Item            | Valor                                                                                         |
| --------------- | --------------------------------------------------------------------------------------------- |
| Merge           | #646 → `main` `24fdf409` (head validado `c4d941b9`, 5 gates verdes)                           |
| Publicação      | Lovable `1dcb1301` em gamepro.network (Chrome físico); bundle com `1.1.2`; Workers smoke PASS |
| Pendente (dono) | importações reais FACEIT/GC/Steam na conta de teste (contas sem partidas/não conectadas)      |
| Rollback        | `git revert -m 1 24fdf409` via PR + publicar                                                  |

## Normalizer 1.1.2 — homologação sintética de produção — 2026-12-15

| Item            | Valor                                                                                                                                      |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| PR              | #648 (aberto, sem merge) — workflow `Normalizer E2E` em stack descartável; `docs/hybrid-parser/NORMALIZER_1_1_2_SYNTHETIC_HOMOLOGATION.md` |
| E2E sintético   | run `49528951615`: `.dem`/zstd±checksum/bzip2/gzip → Normalizer → upload → fila → demoparser2 0.42.2 → RAW/HOT → processed → ACK: PASS     |
| Negativos       | zstd checksum, bzip2 CRC, gzip CRC32, zstd truncado recusados antes do upload                                                              |
| Produção        | inalterada: Lovable `1dcb1301`, Railway `5808f41e`, fila 0 pendentes                                                                       |
| Pendente (dono) | autorizar merge de #648 (só testes/docs, sem publicação); partidas reais FACEIT/GC/Steam continuam NOT TESTED                              |
