# CS2 PRO PARSER LAB 4.0 — fase 2: otimização do Python (cópias isoladas)

Data: 2026-12-13. Máquina de medição: contêiner Linux do agente, **2 vCPU, 8 GiB** (VM de
nuvem; não é máquina física). Demo de tempo: `test60` (pública, `84a1a419…`, 60 MiB). Demo de
equivalência adicional: `cache112` (privada, `985f5b78…`, 107 MiB; só local, nunca em CI).

## 1. Regra de isolamento (comprovada)

- Nenhum arquivo de `services/cs2-demo-parser` foi editado. Os pinos SHA-256 de
  `browserOfficial.constants.ts` continuam iguais; a identidade do motor B continua
  `browser-official:b251853d7de9edf4`.
- As cópias estão em `lab/parser-lab/accel/cs2pro_lab_accel.py`. `install()` troca, **em memória**,
  as funções oficiais pelas cópias; `uninstall()` devolve as originais (testado).
- Só o laboratório liga: `LAB_ACCEL` (harness Node e referência CPython), `?accel=1` (página de
  laboratório do navegador) e a caixa "Lab 4.0: cópias aceleradas" (Lab Railway). O caminho do
  produto não tem essa opção.

## 2. Hipóteses e experimentos

| ID      | Função oficial                          | Hipótese registrada antes                                                                               | O que a cópia faz                                                                                                                         |
| ------- | --------------------------------------- | ------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| E-PY-1  | `raw_evidence.field_coverage`           | 4 passadas por propriedade + `sorted()` de todos os ticks; 10 M chamadas a `_int`/`_num`                | uma extração de coluna por propriedade; ticks decodificados uma vez                                                                       |
| E-PY-1b | idem                                    | `min()`/`max()` nativos e um caminho rápido de tipo cortam mais                                         | `type(v) is int` (com limite ±2¹⁰⁰⁰) / `float` finito antes dos helpers oficiais; o resto passa pelos helpers oficiais                    |
| E-PY-2  | `parser._parse_round_state_transitions` | `iterrows()` cria uma `Series` por tick                                                                 | listas por coluna (`.tolist()`) e dicionário por time; mesma máquina de estados, linha a linha                                            |
| E-PY-3  | `_records` (parser e raw_evidence)      | `to_dict(orient="records")` passa por `itertuples` e `maybe_box_native` por célula                      | colunas → listas, `zip` → dicts; mesma regra de _boxing_ do pandas                                                                        |
| E-PY-3b | idem                                    | no Pyodide (sem pyarrow) as colunas de texto são `StringDtype("python")` e são iteradas célula a célula | usa o `ndarray` de apoio (mesmos objetos); pula `maybe_box_native` para `str/int/float/bool/None` (devolve o próprio objeto — verificado) |
| E-PY-4  | `raw_evidence.mapping_inventory`        | 517 mil linhas de granada × 8 chaves = 4 M `set.add` só para descobrir quais chaves existem             | o **código oficial** roda sobre uma linha-modelo por sequência distinta de chaves (a função só faz `for key in row`)                      |
| E-PY-5  | importação dos módulos oficiais         | ~3 s de `compile()` dentro do RUN no Pyodide                                                            | importar antes do RUN (`LAB_PREIMPORT` / `?preimport=1`)                                                                                  |

## 3. Equivalência (todas as cópias)

1. **Testes de propriedade** (`lab/parser-lab/accel/test_accel_equivalence.py`): compara a cópia
   com a função oficial em entradas aleatórias adversariais — `NaN`, `±inf`, `-0.0`, `bool`,
   escalares numpy, `int` gigantes (2¹¹⁰⁰), `ndarray` como valor, chaves ausentes, colunas
   `Int64`/datetime/objeto/texto Python, _frames_ sem colunas, linhas que não são `dict`. Compara
   **valor + tipo + ordem das chaves** e, quando a função oficial levanta exceção, o **mesmo tipo
   e a mesma mensagem**.
   - CPython 3.12.16 / pandas 3.1.1 / numpy 2.5.5: 3.000 iterações — PASS.
   - Pyodide (CPython 3.14.2 / pandas 3.0.2 / numpy 2.4.6): 1.000 iterações — PASS
     (`lab/parser-lab/accel/pyodide_property_test.mjs`, reproduzível localmente com o Pyodide e
     as rodas pinadas; a CI roda só a versão CPython).
2. **Saída inteira, campo a campo** (`/tmp/l4/deepdiff.py`: tipos, ordem de chaves, listas):
   | Demo     | Ambiente                   | Base × cópias                                | Diferenças      |
   | -------- | -------------------------- | -------------------------------------------- | --------------- |
   | test60   | CPython nativo             | `cpy_base_1` × `cpy_accel_1`                 | só `timings_ms` |
   | test60   | Pyodide (Node)             | `eq_base` × `eq_v3pre` (cópias + pré-import) | só `timings_ms` |
   | test60   | Pyodide (Node)             | `eq_base` × `eq_v3pf` (+ prefetch)           | só `timings_ms` |
   | cache112 | CPython nativo             | `c112_cpy_base` × `c112_cpy_accel`           | só `timings_ms` |
   | cache112 | Pyodide (Node)             | `c112_eq_base` × `c112_eq_accelpf`           | só `timings_ms` |
   | test60   | Chrome (headless, digests) | `ch_base_1` × `ch_lab_dig_1`                 | só `timings_ms` |
3. **Comparador oficial do laboratório** (`compare.py`, leaf a leaf, contra a referência CPython):
   test60 9.697.112 folhas, 0 diferenças semânticas; cache112 (CPython base × Pyodide
   cópias+prefetch) 11.846.974 folhas, 0 diferenças semânticas e 0 de ambiente.

### Revisão independente (fase 15): divergências em entradas não realistas, corrigidas

| Achado                 | Entrada                                                                                                  | Correção                                                                                                   |
| ---------------------- | -------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| M1 `field_coverage`    | tick gigante numa linha onde a propriedade é `None`; lista de propriedades vazia; linha que não é `dict` | lista vazia → `[]`; qualquer falha ao decodificar os ticks → função oficial                                |
| M2 `mapping_inventory` | chaves `1`, `True`, `1.0` (iguais como chave de dict, textos diferentes)                                 | só chaves `str` são deduplicadas; o resto → função oficial                                                 |
| M3 estado de rounds    | _frame_ só numérico (iterrows converte int64 em float64: 2⁵³ colapsa); rótulos duplicados                | valores lidos via `iterrows()` como no oficial quando o tipo comum não é `object` ou há rótulos duplicados |
| M4 `install()`         | chamado duas vezes                                                                                       | segunda chamada não faz nada; teste de `uninstall()` deixou de ser vazio                                   |

Todos viraram casos fixos dos testes (também comparam a **mensagem** das exceções, exceto o
surrogate do digest, onde só a posição na mensagem difere). Os _frames_ reais do `parse_ticks`
têm a coluna `name` e seguem o caminho rápido; equivalência completa repetida com a versão v6
(test60, saída inteira igual à base).

### Regressões encontradas pelos testes (e corrigidas antes de qualquer medição aprovada)

| Problema                                                                                          | Como apareceu                                     | Correção                                                  | Teste que impede a volta                     |
| ------------------------------------------------------------------------------------------------- | ------------------------------------------------- | --------------------------------------------------------- | -------------------------------------------- |
| `int` gigante (> 1e308) era **ignorado** pela cópia, mas a função oficial levanta `OverflowError` | teste de propriedade com `2**1100`                | o caminho rápido só vale para `                           | v                                            | < 2**1000`; o resto passa por `_num`/`_int` oficiais | `SCALARS` inclui `2**1100`, `-(2**1001)`, `2**999` |
| `None in col` chamaria `__eq__` de um `ndarray` (erro de verdade ambígua)                         | revisão do código + `np.array([1, 2])` nos testes | teste de identidade (`is not None`)                       | `SCALARS` inclui `np.array`                  |
| _frame_ sem colunas: pandas 3.1.1 dá um `{}` por linha; pandas 3.0.2 (Pyodide) dá outro resultado | teste no Pyodide falhou, no CPython passou        | sem colunas → caminho oficial, qualquer que seja a versão | `pd.DataFrame(index=[0, 1])` nos casos fixos |

## 4. Resultados de tempo

Todas as rodadas abaixo: alternadas (base, cópia, base, cópia…), mesma demo, mesmos bytes,
5 rodadas medidas por modo. "run" = `runOfficialPipeline` (parse + evidência + HOT); "Python"
= run − tempo das chamadas WASM.

### Pyodide (harness Node, o mesmo runtime do navegador)

| Série                                    | Modo                       | run mediana (s) | DP   | Python mediana (s) | Ganho run   | Ganho Python |
| ---------------------------------------- | -------------------------- | --------------- | ---- | ------------------ | ----------- | ------------ |
| v1 (`pyo_ab.log`)                        | base                       | 38,64           | 0,70 | 28,4               | —           | —            |
| v1                                       | cópias v1 (E-PY-1/2/3)     | 26,36           | 0,67 | 16,1               | **−31,8 %** | −43,3 %      |
| v3 (`pyo_ab3.log`, ambos com pré-import) | base                       | 37,37           | 0,53 | 26,69              | —           | —            |
| v3                                       | cópias v3 (E-PY-1b/2/3b/4) | 22,46           | 0,72 | 11,52              | **−39,9 %** | **−56,8 %**  |
| v5 (`pyo_ab6.log`, ambos com pré-import) | base                       | 34,85           | 0,49 | 24,64              | —           | —            |
| v5                                       | cópias v5 (v3 + E-MEM-1/2) | **20,66**       | 0,73 | 10,56              | **−40,7 %** | **−57,1 %**  |

Correção registrada: a série v1 comparava a cópia (cuja instalação já importa `parser` e
`raw_evidence` fora do RUN) com uma base que importava tudo dentro do RUN. Por isso a série v3
pré-importa os módulos **nos dois modos**; o −39,9 % é a medida justa.

### CPython nativo (mesma máquina; ruído maior)

| Demo                | base (s, parse)    | cópias (s, parse)  | Ganho  |
| ------------------- | ------------------ | ------------------ | ------ |
| test60 (3 rodadas)  | 34,5 / 40,0 / 30,1 | 23,3 / 28,0 / 23,1 | ~−28 % |
| cache112 (1 rodada) | 46,9               | 40,6               | −13 %  |

### Pré-import (E-PY-5)

No Node, importar os módulos oficiais leva ~3,0 s; no Chrome, 0,13 s depois que as cópias já
importaram `parser`/`raw_evidence` durante PACKAGES. **Não reduz o tempo total**: só muda o
estágio em que o custo aparece. Vale só se o Worker for iniciado antes de o jogador escolher o
arquivo. Decisão: **PARCIAL** — mantido como opção de laboratório; não conta como ganho.

## 5. Memória das cópias

| Série                                            | RSS pico base (MiB) | RSS pico cópias (MiB)                                |
| ------------------------------------------------ | ------------------- | ---------------------------------------------------- |
| v1 (sem `mapping_inventory`)                     | 1.269               | 1.178 (−7,2 %)                                       |
| v3 (todas)                                       | 1.286               | 1.318 (+2,5 %)                                       |
| v5 (v3 + digest em lotes e `_records` em blocos) | 1.281               | **982 (−23,3 %)**; heap Python 703 → 322 MiB (−54 %) |

A v3 piorava a memória; a análise que levou à v5 está em `PARSER_LAB_4_MEMORY_REPORT.md`.

## 6. Decisões

| ID                                          | Resultado                         | Decisão                         |
| ------------------------------------------- | --------------------------------- | ------------------------------- |
| E-PY-1/1b                                   | PASS (equivalência total)         | **APROVADO** (laboratório)      |
| E-PY-2                                      | PASS                              | **APROVADO** (laboratório)      |
| E-PY-3/3b                                   | PASS                              | **APROVADO** (laboratório)      |
| E-PY-4                                      | PASS                              | **APROVADO** (laboratório)      |
| E-PY-5                                      | sem ganho no tempo total          | PARCIAL (só latência percebida) |
| E-MEM-1/2 (memória, mesma camada de cópias) | PASS                              | **APROVADO** (laboratório)      |
| numpy/polars/pyarrow no pipeline            | exigiria mudar o contrato oficial | NÃO APLICÁVEL                   |

"Aprovado" aqui quer dizer: aprovado **no laboratório**. Levar isso ao parser oficial é decisão
do dono e exigiria mudar o código oficial (e o motor A junto), com nova validação.
