# CS2 PRO — Server Parser Lab 1.1 — Processo pai: experimentos P1, P4 e P5

**Escopo:** só as cópias experimentais (`lab/server-parser/engine_b`, `engine_b_p5`). Não foram alterados:
- o RAW, o HOT e o CANONICAL oficiais;
- o Metrics Engine;
- o parser de produção.

## O que cada experimento muda

| ID | Onde | Mudança | Por que os bytes não mudam |
| --- | --- | --- | --- |
| **P1** | `engine_b/raw_artifact.py`, `RawArtifactWriter.write` | Deixa de chamar `len(gzip.compress(line))` em toda linha só para conferir o limite de 8 MiB, quando o tamanho da linha já garante que o gzip não passa dele | O teto usado (*n* + ⌈n/8⌉ + ⌈n/64⌉ + 5, o limite conservador histórico do zlib, mais 18 bytes do invólucro gzip que o `gzip.compress(mtime=0)` do CPython 3.12 escreve) nunca é menor que o tamanho real. Linhas de até 7.354.375 bytes não podem estourar; linhas maiores fazem exatamente a conferência original. Nenhum byte gravado depende dessa conferência |
| **P4** | `engine_b/raw_artifact.py`, `_stable` | Um registro **plano** (dict sem dict/list/tuple dentro) é codificado direto; só se der `ValueError` (NaN/inf, que `_json_safe` troca por `null`) vai pelo caminho original. Qualquer registro aninhado vai sempre pelo caminho original | Com `allow_nan=False`, exatamente os floats não finitos fazem o `json.dumps` falhar. Sem eles, `_json_safe` devolve uma cópia idêntica. **Correção da revisão independente:** a primeira versão também acelerava registros aninhados, e uma aninhação muito profunda (≈1.000–5.000 níveis) daria bytes em B onde A dá `RecursionError`. Agora só registros planos usam o caminho rápido |
| **P5** (experimento, **não adotado**) | `engine_b_p5/parser_child.py`, `_encode` | O arquivo de transporte filho → pai sai só em ASCII (`ensure_ascii=True`). O `json.loads` do pai reconstrói os mesmos objetos, mas a `str` passa de 2 para 1 byte por caractere | Os objetos do pai são os mesmos, então HOT, RAW e manifesto ficam idênticos (comprovado abaixo). **O arquivo interno muda**, então a prova do Lab 1.0 (arquivo do filho byte a byte) não vale para P5 |

## Método

Para cada uma das 28 demos (`tools/p1_equivalence_run.py`):
1. Uma execução do filho de B, cujo SHA-256 tem que ser igual ao da saída de A.
2. Sobre esse mesmo arquivo, o pai de A e o pai de B (`tools/parent_compare.py`), em ordem alternada.
3. Comparação de:
   - o SHA-256 do HOT;
   - cada chunk RAW (seção, índice, linhas, tamanho, SHA-256, encadeamento);
   - o SHA-256 do manifesto;
   - a raiz RAW.

Uma referência vazia nunca conta como igual. Para P5 (`tools/p5_equivalence_run.py`): filho de `engine_b_p5` + pai de `engine_b_p5`, comparados com os digests do pai de A.

**Testes unitários** (`tools/test_raw_p1.py`):
- P1: 51 casos do teto, com dados aleatórios incompressíveis, zeros e texto, incluindo ±1 byte em volta do limiar;
- P4: 3.019 estruturas, incluindo NaN, ±inf, −0.0, tuplas, chaves não-string, objetos não serializáveis, referência circular e **aninhação de 10 a 6.000 níveis**.
- Resultado: 0 diferenças. A versão anterior de P4 falha nos casos profundos, então o teste detecta o erro.
- O teste de mutação de P4 (aceitar NaN no caminho rápido) produz 692 diferenças.

## P1 + P4 — resultado final (28/28 EQUIVALENT; contêiner com 2 vCPU, sem outra carga)

| Demo | MB | Chunks | RAW A (s) | RAW B (s) | Δ tempo | CPU RAW A (s) | CPU RAW B (s) | Pico do pai A = B (MiB) | Raiz RAW (A = B) | Veredito |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| public-test60 | 60.6 | 29 | 8.76 | 5.15 | -41.2% | 8.72 | 5.14 | 502 | `acc11a715d04` | EQUIVALENT |
| D01 | 112.2 | 32 | 10.53 | 6.72 | -36.2% | 10.49 | 6.71 | 618 | `23981788e022` | EQUIVALENT |
| D02 | 148.7 | 45 | 14.54 | 9.16 | -37.0% | 14.52 | 9.14 | 847 | `b5ec7d6c7b9c` | EQUIVALENT |
| D03 | 150.9 | 41 | 13.65 | 8.11 | -40.6% | 13.58 | 8.08 | 770 | `ee978046be44` | EQUIVALENT |
| D04 | 186.6 | 53 | 18.46 | 11.29 | -38.8% | 18.45 | 11.26 | 1048 | `7e591857146d` | EQUIVALENT |
| D05 | 191.5 | 48 | 16.92 | 10.09 | -40.4% | 16.85 | 10.06 | 937 | `6d644a16bc68` | EQUIVALENT |
| D06 | 193.2 | 60 | 22.36 | 14.02 | -37.3% | 22.28 | 13.95 | 1215 | `52108a293913` | EQUIVALENT |
| D07 | 196.7 | 53 | 17.87 | 11.87 | -33.6% | 17.85 | 11.81 | 1040 | `05a3d71d8773` | EQUIVALENT |
| D08 | 219.5 | 58 | 21.33 | 12.64 | -40.7% | 21.27 | 12.63 | 1174 | `00cc0424147c` | EQUIVALENT |
| D09 | 228.8 | 58 | 21.50 | 13.26 | -38.3% | 21.44 | 13.22 | 1176 | `7e698b1fbfe1` | EQUIVALENT |
| D10 | 247.5 | 65 | 23.68 | 14.62 | -38.3% | 23.64 | 14.58 | 1337 | `96a083bbed21` | EQUIVALENT |
| D11 | 247.8 | 62 | 22.59 | 13.77 | -39.1% | 22.56 | 13.72 | 1257 | `4d61139d95dd` | EQUIVALENT |
| D12 | 252.7 | 63 | 22.78 | 14.01 | -38.5% | 22.73 | 13.98 | 1262 | `281b5728daf6` | EQUIVALENT |
| D13 | 266.5 | 78 | 28.83 | 17.71 | -38.6% | 28.76 | 17.68 | 1609 | `6f8d884c8f1e` | EQUIVALENT |
| D14 | 276.6 | 82 | 31.30 | 19.83 | -36.6% | 31.20 | 19.77 | 1702 | `e9306802fc94` | EQUIVALENT |
| D15 | 288.0 | 73 | 27.52 | 16.98 | -38.3% | 27.46 | 16.95 | 1513 | `cad5814ebb23` | EQUIVALENT |
| D16 | 303.9 | 81 | 30.55 | 19.08 | -37.5% | 30.48 | 18.99 | 1686 | `a055fc0ca5ee` | EQUIVALENT |
| D17 | 305.7 | 79 | 30.19 | 18.39 | -39.1% | 30.10 | 18.37 | 1632 | `411350c7d2ef` | EQUIVALENT |
| D18 | 311.0 | 83 | 32.17 | 19.50 | -39.4% | 32.09 | 19.42 | 1721 | `3b04a36f0aab` | EQUIVALENT |
| D19 | 313.4 | 71 | 25.82 | 15.84 | -38.6% | 25.79 | 15.82 | 1429 | `d293bf604b19` | EQUIVALENT |
| D20 | 362.2 | 82 | 32.22 | 18.85 | -41.5% | 32.04 | 18.80 | 1713 | `cf1322f4fa64` | EQUIVALENT |
| D21 | 365.2 | 98 | 37.23 | 23.27 | -37.5% | 37.18 | 23.21 | 2058 | `1b723ca9c04e` | EQUIVALENT |
| D22 | 371.0 | 133 | 50.98 | 30.81 | -39.6% | 50.84 | 30.75 | 2818 | `b4cc4d0d7296` | EQUIVALENT |
| D23 | 382.0 | 100 | 38.05 | 23.80 | -37.5% | 38.00 | 23.75 | 2091 | `b0534881a01f` | EQUIVALENT |
| D24 | 383.1 | 99 | 38.67 | 23.02 | -40.5% | 38.55 | 22.97 | 2118 | `74ab3bf69428` | EQUIVALENT |
| D25 | 390.8 | 110 | 42.21 | 25.89 | -38.7% | 42.16 | 25.81 | 2363 | `b52a6e7e503c` | EQUIVALENT |
| D26 | 415.8 | 118 | 45.51 | 28.34 | -37.7% | 45.44 | 28.30 | 2492 | `07eea93ca039` | EQUIVALENT |
| D27 | 473.7 | 167 | 65.82 | 41.89 | -36.4% | 65.74 | 41.81 | 3581 | `e05b130f1fbe` | EQUIVALENT |

**Resumo:**
- **Bytes:** 28/28 idênticos (HOT, todos os chunks, manifesto e raiz).
- **Tempo de gravação do RAW:** −33,6% a −41,5% (mediana −38,5%). Soma nas 28 demos: 792 s → 488 s.
- **CPU da gravação:** −33,8% a −41,3%.
- **Pico de memória do pai:** **inalterado** (±0,2 MiB). P1 e P4 tiram trabalho, não memória.
- **Determinismo:** os digests de A nesta rodada são idênticos aos da rodada anterior.
- **Histórico:** antes da correção de P4, o ganho era −41% a −49%. Ficou menor porque registros aninhados voltaram ao caminho original.

## P5 — resultado (28/28 EQUIVALENT em HOT/RAW/manifesto; arquivo interno diferente)

| Demo | MB | Arquivo de transporte B (MiB) | Arquivo P5 (MiB) | Pico do pai B (MiB) | Pico do pai P5 (MiB) | Δ pico | HOT/RAW/manifesto = A |
| --- | --- | --- | --- | --- | --- | --- | --- |
| public-test60 | 60.6 | 96 | 101 | 502 | 415 | -17.2% | sim |
| D01 | 112.2 | 117 | 120 | 618 | 513 | -17.0% | sim |
| D02 | 148.7 | 163 | 169 | 847 | 703 | -16.9% | sim |
| D03 | 150.9 | 148 | 154 | 770 | 640 | -16.8% | sim |
| D04 | 186.6 | 200 | 200 | 1048 | 849 | -19.1% | sim |
| D05 | 191.5 | 178 | 178 | 937 | 759 | -19.0% | sim |
| D06 | 193.2 | 232 | 232 | 1215 | 983 | -19.1% | sim |
| D07 | 196.7 | 198 | 202 | 1040 | 854 | -17.9% | sim |
| D08 | 219.5 | 226 | 226 | 1174 | 949 | -19.2% | sim |
| D09 | 228.8 | 225 | 225 | 1176 | 951 | -19.1% | sim |
| D10 | 247.5 | 255 | 255 | 1337 | 1082 | -19.1% | sim |
| D11 | 247.8 | 242 | 242 | 1257 | 1015 | -19.3% | sim |
| D12 | 252.7 | 243 | 243 | 1262 | 1019 | -19.2% | sim |
| D13 | 266.5 | 309 | 309 | 1609 | 1300 | -19.2% | sim |
| D14 | 276.6 | 329 | 329 | 1702 | 1373 | -19.3% | sim |
| D15 | 288.0 | 290 | 290 | 1513 | 1222 | -19.2% | sim |
| D16 | 303.9 | 323 | 323 | 1686 | 1362 | -19.2% | sim |
| D17 | 305.7 | 313 | 313 | 1632 | 1320 | -19.2% | sim |
| D18 | 311.0 | 335 | 335 | 1721 | 1386 | -19.5% | sim |
| D19 | 313.4 | 276 | 276 | 1430 | 1153 | -19.3% | sim |
| D20 | 362.2 | 329 | 329 | 1713 | 1384 | -19.2% | sim |
| D21 | 365.2 | 398 | 398 | 2058 | 1660 | -19.3% | sim |
| D22 | 371.0 | 547 | 568 | 2818 | 2335 | -17.2% | sim |
| D23 | 382.0 | 405 | 405 | 2092 | 1686 | -19.4% | sim |
| D24 | 383.1 | 406 | 406 | 2118 | 1712 | -19.2% | sim |
| D25 | 390.8 | 454 | 457 | 2364 | 1924 | -18.6% | sim |
| D26 | 415.8 | 484 | 484 | 2492 | 2008 | -19.4% | sim |
| D27 | 473.7 | 700 | 700 | 3582 | 2881 | -19.6% | sim |

**Resumo:**
- **Pico de memória do pai:** **−16,8% a −19,6%** (D27: 3.582 → 2.881 MiB).
- **Saídas:** HOT, RAW e manifesto idênticos aos de A nas 28 demos.
- **Arquivo de transporte:** quase do mesmo tamanho.

**Por que não foi adotado agora (revisão independente, MAJOR-2):**
- **Erro com surrogate isolado:** uma string com um "surrogate isolado" (código Unicode inválido) faz A e B falharem ao escrever o arquivo (`UnicodeEncodeError` → `INVALID_OUTPUT`). Com P5, a escrita funciona e o erro aparece depois, no pai, com outra classe de falha.
- **Prova diferente:** o critério de equivalência deixa de ser o arquivo do filho.

**Para adotar no futuro:**
- reproduzir a falha de A para surrogates isolados, ou confirmar que o demoparser2 nunca os produz (ele devolve strings Rust válidas);
- refazer a prova com esse critério.

## Escala do ganho dentro do job inteiro

- Medido na homologação de 8 vCPU (`SERVER_PARSER_LAB_1_1_HOMOLOGATION_RESULTS.md`).
- Lá rodou a versão anterior de P4, do commit `2a3cb63d`, também com HOT e RAW iguais aos de A em todas as execuções.
