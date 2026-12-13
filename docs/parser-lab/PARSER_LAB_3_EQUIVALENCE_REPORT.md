# CS2 PRO PARSER LAB 3.0 — fase 7: segurança e equivalência

Condição principal da missão: toda otimização e todo ambiente precisam produzir o **mesmo**
resultado do parser oficial. Qualquer diferença reprova.

## Como a equivalência é provada (três níveis, nenhum parcial vale como total)

| Nível                                      | O que compara                                                                                                                                                                                                                                                     | Onde                                                                                                         |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| 1. Folha a folha, documento completo       | `parsed` (saída de `parse_demo_file`) + `prepared_evidence` (RAW) + `hot`. Cada folha é comparada com o tipo exato (int ≠ float ≠ bool; NaN = NaN). Só `timings_ms` fica de fora (relógio). test60 = **9.697.112 folhas**                                         | `scripts/browser-official/lab/compare.py`, contra a referência CPython exata (3.12.16 + pacotes da produção) |
| 2. Comparador do laboratório A × B         | árvores de digests + HOT completo + **mesmo SHA-256 de entrada** (`sameDemoBytes`; hash ausente ou diferente = NOT_COMPARABLE) + cadeia de contrato oficial (CANONICAL, integridade, métricas) + contagens. Identidade e ambiente ficam separados da jogabilidade | `lab/parser-lab/server/comparator.py` + `comparator/chain.mjs` (Railway e CI)                                |
| 3. Impressão digital independente do motor | um digest por seção do HOT + um digest sobre **todas** as folhas RAW/parse que não são identidade nem ambiente; usado para comparar execuções feitas em máquinas diferentes (CI) com o motor A                                                                    | `comparator.fingerprint`; endpoint `GET /api/runs/{id}/fingerprint/{A\|B}`                                   |

Nenhuma normalização esconde diferenças: os campos tratados como identidade ou ambiente são
listados por caminho (`IDENTITY`, `ENVIRONMENT` no comparador) e entram no relatório como
diferenças de identidade/ambiente, nunca são descartados em silêncio.

## Resultados

| Caso                                                                                                                  | Nível                                                            | Resultado                                                                                                                                     |
| --------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Baseline (WASM pinado `bf6e0d34`), Node, test60 ×3                                                                    | 1                                                                | **EQUIVALENT** ×3, 0 diferenças em 9.697.112 folhas                                                                                           |
| wasm-opt O2 / O3 / O4, ×3 cada                                                                                        | 1                                                                | **EQUIVALENT** ×9                                                                                                                             |
| LTO fat + cu1, ×3                                                                                                     | 1                                                                | **EQUIVALENT** ×3                                                                                                                             |
| LTO + SIMD128, ×3                                                                                                     | 1                                                                | **EQUIVALENT** ×3                                                                                                                             |
| GC do CPython (disable / freeze / threshold), ×3 cada                                                                 | 1 (só HOT: 212.894 folhas; `parsed` não foi pedido nesta sessão) | HOT **igual** ×12 → nenhuma diferença no que o app consome; nível 1 completo não executado para o GC (rejeitado antes)                        |
| Matriz da CI: Linux Chromium (1/2/4 vCPU; 4 GB/8 GB/sem limite), Firefox, WebKit; macOS Chrome, Edge, Firefox, WebKit | 3                                                                | **impressão digital do B = A em 100% das execuções concluídas** (`matrix_summary.py`; o job falha em qualquer diferença)                      |
| Linux CI, A+B no contêiner do laboratório                                                                             | 2                                                                | EQUIVALENT (ver `PARSER_LAB_3_ENVIRONMENT_MATRIX.md`)                                                                                         |
| Laboratório real (Railway + navegadores do operador), 2.0 e 3.0                                                       | 2                                                                | Edge e Chrome: todas as comparações concluídas EQUIVALENT (60 MB e 112 MB); runs lentos do Chrome continuam EQUIVALENT (lentidão ≠ diferença) |
| Fixtures corrompidas (trunc50, magic8, zero4k_at40, header16)                                                         | —                                                                | falha nos dois motores, mesma classe (`CLIENT_DEMO_CORRUPTED` × erro do parser); nunca um sucesso                                             |

## Regressões e testes novos desta missão

- `test_missing_demo_hashes_are_never_the_same_bytes` (Lab 2.0, mantido).
- `test_fingerprint_of_a_stored_engine_result_has_digests_only` (3.0).
- `test_abandoned_engine_b_run_fails_and_never_stays_stuck` (3.0): uma execução abandonada nunca
  vira sucesso nem produz CANONICAL.
- `matrix_summary.py` sai com código 1 se **qualquer** execução bem-sucedida tiver impressão digital
  diferente do motor A: uma versão mais rápida com resultado diferente é reprovada automaticamente.
- O `/api/benchmarks/compare` marca como regressão: veredito DIFFERENT/FAILED/INCOMPLETE,
  NOT_COMPARABLE com os dois motores bem-sucedidos, taxa de sucesso menor, ou tempo/memória +10%.

## Conclusão

Nenhuma otimização testada nem nenhum ambiente testado alterou um único valor do resultado.
Equivalência de resultados **não** é prontidão para produção: ela diz que o motor B calcula o mesmo
que o parser oficial onde rodou, não que ele roda bem em qualquer computador (ver Chrome e
capacidade).
