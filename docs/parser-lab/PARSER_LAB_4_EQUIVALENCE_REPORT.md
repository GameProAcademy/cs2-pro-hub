# CS2 PRO PARSER LAB 4.0 — fase 11: equivalência total

Regra: qualquer divergência rejeita a otimização. O motor A nunca foi alterado para concordar com
o B. As cópias aceleradas são comparadas com as **funções oficiais** e com a **saída oficial**.

## 1. Níveis de prova

| Nível                        | Ferramenta                                       | O que compara                                                                                                                        |
| ---------------------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| função                       | `lab/parser-lab/accel/test_accel_equivalence.py` | cópia × função oficial: valor, **tipo**, ordem de chaves; mesma exceção (tipo e mensagem)                                            |
| saída inteira, mesmo motor   | `/tmp/l4/deepdiff.py`                            | runner JSON completo (parse + evidência + HOT): tipos, ordem de chaves, listas, NaN                                                  |
| saída inteira, entre motores | `scripts/browser-official/lab/compare.py`        | leaf a leaf contra a referência CPython (motor A em código), RAW/HOT/eventos/jogadores/ticks/granadas/métricas/integridade/contagens |
| CI                           | matriz Lab 4.0                                   | _fingerprint_ (seções HOT + 1.012 digests RAW/parse) de cada execução × motor A                                                      |

## 2. Testes de propriedade (por função)

| Função oficial                   | Casos adversariais incluídos                                                                                                                                                                                                                                |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `field_coverage`                 | NaN, ±inf, −0.0, `bool`, escalares numpy (`int64`, `float32`, `bool_`), `int` > 1e308 (exceção), `ndarray` como valor, chave ausente × `None`, ticks inválidos (`3.5`, `True`, `None`), propriedades repetidas                                              |
| `_records` (2 versões)           | int/float32/float64/bool/objeto/texto/`Int64` com NA/datetime/texto Python (NA e NaN), _frame_ vazio, sem colunas, lista, `None`; blocos de 1, 3, 7 e 65.536 linhas                                                                                         |
| `_parse_round_state_transitions` | warmup, freeze, _resets_ do contador, vencedor concordante/discordante/ausente, NaN no contador, colunas ausentes, _frame_ vazio, `None`, exceção, sem jogadores                                                                                            |
| `mapping_inventory`              | chaves reais de eventos/propriedades, tabelas `None`/vazias, linhas que são tuplas/strings, linha não-hashable (caminho oficial)                                                                                                                            |
| `deterministic_digest`           | listas maiores que o lote (lotes 1, 2, 5, 4.096), não-listas, NaN/inf/−0.0/`bool`/`int` gigante, unicode, aninhamento, referência circular (mesmo `ValueError`), surrogate inválido (mesmo **tipo**; posição na mensagem difere — ver relatório de memória) |

| Ambiente                                              | Iterações              | Resultado                                                                                                                                        |
| ----------------------------------------------------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| CPython 3.12.16 / pandas 3.1.1 / numpy 2.5.5 (local)  | 600–3.000 por execução | PASS                                                                                                                                             |
| Pyodide (CPython 3.14.2 / pandas 3.0.2 / numpy 2.4.6) | 1.000 (v1, v3 e v5)    | PASS                                                                                                                                             |
| GitHub Actions (CPython 3.12, lock do laboratório)    | 1.500                  | PASS (job "Unit" do run `49175743908`; o passo de vitest falhou por usar `npm ci` num repositório com `bun.lock` — corrigido no commit seguinte) |

## 3. Saída inteira

| Demo                      | Ambiente                 | Comparação                               | Resultado               |
| ------------------------- | ------------------------ | ---------------------------------------- | ----------------------- |
| test60                    | CPython nativo           | base × cópias                            | só `timings_ms` diferem |
| test60                    | Pyodide (Node)           | base × cópias v3 + pré-import            | só `timings_ms`         |
| test60                    | Pyodide (Node)           | base × cópias v3 + prefetch              | só `timings_ms`         |
| test60                    | Pyodide (Node)           | base × cópias v4                         | só `timings_ms`         |
| test60                    | Pyodide (Node)           | base × **cópias v5 + prefetch**          | só `timings_ms`         |
| test60                    | Chrome headless, digests | base × cópias v3 + prefetch + pré-import | só `timings_ms`         |
| cache112 (privada, local) | CPython nativo           | base × cópias v3                         | só `timings_ms`         |
| cache112 (privada, local) | Pyodide (Node)           | base × cópias v3 + prefetch              | só `timings_ms`         |
| cache112 (privada, local) | Pyodide (Node)           | base × **cópias v5 + prefetch**          | só `timings_ms`         |
| 6 demos corrompidas       | Pyodide (Node)           | base × v5 + prefetch                     | mesmo erro / mesmo HOT  |

Comparador oficial (leaf a leaf, contra o CPython):

| Demo     | Comparação                                       | Folhas     | Semânticas | Ambiente                                                                       |
| -------- | ------------------------------------------------ | ---------- | ---------- | ------------------------------------------------------------------------------ |
| test60   | referência × Pyodide cópias v1/v2/v3/v3+prefetch | 9.697.112  | 0          | 14 (as mesmas 14 da base: caminho do módulo e digests do catálogo do ambiente) |
| test60   | CPython base × CPython cópias                    | 9.697.112  | 0          | **0**                                                                          |
| cache112 | CPython base × Pyodide cópias v3 + prefetch      | 11.846.974 | 0          | **0**                                                                          |
| cache112 | CPython base × Pyodide **cópias v5 + prefetch**  | 11.846.974 | 0          | **0**                                                                          |

## 4. Matriz de CI (navegadores reais e Playwright)

Run `49175743908`: 84/84 execuções do motor B (base e Lab 4.0; Chromium, Chrome, Edge, Firefox,
WebKit; Linux, Windows, macOS) com _fingerprint_ igual ao do motor A no mesmo runner.

## 5. Regressões encontradas e testes que as impedem

- Pelos testes de propriedade: `PARSER_LAB_4_PYTHON_OPTIMIZATION.md` §3 (`int` gigante,
  `None in col` com `ndarray`, _frame_ sem colunas entre versões do pandas).
- Pela revisão independente (M1–M4: ticks não lidos pelo oficial, chaves não-`str`, _upcast_ do
  `iterrows`, instalação dupla) e pelo caminho de orçamento de memória do prefetch (I1): todos
  corrigidos e cobertos por testes. Eram entradas que o demoparser2 não produz, mas a regra é
  igualdade em qualquer entrada.

## 6. Veredito

Nenhuma divergência semântica em nenhum nível. Todas as otimizações aprovadas preservam RAW, HOT,
CANONICAL (não tocado), eventos, jogadores, ticks, granadas, métricas, integridade, contagens e
erros esperados.
