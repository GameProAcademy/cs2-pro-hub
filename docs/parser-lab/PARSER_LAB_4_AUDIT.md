# CS2 PRO PARSER LAB 4.0 — fase 0: auditoria forense do estado real (2026-12-13, 18:10 BRT)

Convenção deste documento e de todos os relatórios do Lab 4.0:

- **Comprovado** = lido agora no GitHub (`gh api`), no Railway (MCP), no código ou medido nesta máquina.
- **Hipótese** = ainda não medido; está marcado assim.
- **Evidência ausente** = o que não foi possível verificar e por quê.

## 1. GitHub (`gh api repos/GameProAcademy/cs2-pro-hub/pulls`, repositório público)

| Item                                                                   | Estado comprovado                                                                                                                                                                                                                 |
| ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `main`                                                                 | `f5e774a0` — a mesma desde a fase 0 do Lab 2.0; não foi tocada                                                                                                                                                                    |
| PRs do parser no navegador: #604, #612, #619, #625, #629, #630         | abertos, Draft, sem merge                                                                                                                                                                                                         |
| PR #631 (`lab/parser-lab-1-0` @ `ff4e5593`)                            | aberto, Draft, sem merge                                                                                                                                                                                                          |
| PR #632 (`lab/parser-lab-2-0` @ `6d81dd97`)                            | aberto, Draft, sem merge                                                                                                                                                                                                          |
| PR #633 (`lab/parser-lab-3-0` @ `811bbc79`, base `lab/parser-lab-2-0`) | aberto, Draft, sem merge                                                                                                                                                                                                          |
| PRs #605–#611, #613–#616, #618, #620–#624, #626–#628                   | **já estavam com merge** (entre 2026-12-11 07:45 e 2026-12-12 04:34 UTC), feitos pelo dono antes desta missão; são PRs de UX (`px*`), não do parser. Nada foi alterado neles. #617 está aberto e não é Draft (UX, fora do escopo) |
| Branch desta missão                                                    | `lab/parser-lab-4-0`, criada de `origin/lab/parser-lab-3-0` @ `811bbc79`                                                                                                                                                          |

Correção de um registro anterior: o resumo interno dizia "PRs #604–#633 todos abertos". O certo é
o quadro acima. A regra "preservar #604 a #633" vale do mesmo jeito: nenhum foi modificado.

## 2. Railway

| Item                                      | Estado comprovado                                                                                                    |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Produção (`aa2176ec…`, `cs2-demo-parser`) | deployment `c372485e` (commit `4f7466e`, 2026-11-25), SUCCESS; intocado                                              |
| Laboratório `cs2-pro-parser-lab` / `lab`  | deployment ativo `83b609ca` (commit `64a539c`); o mais recente, `9e900069`, ficou SKIPPED (só docs, `watchPatterns`) |
| Fatura                                    | uso de US$ 2,36 no período; cobrança de US$ 5,00 (mínimo do plano Hobby). Sem serviço novo                           |

## 3. O que realmente executa no motor B (medido no Lab 3.0 e reconfirmado agora)

Pipeline: `parse_demo_file` (oficial) → `prepare_evidence` → `build_hot_payload`, dentro do
Pyodide 314.0.8 (CPython 3.14.2), com o código oficial pinado por SHA-256 e o WASM do
demoparser2 0.42.2 (`bf6e0d34…`).

Chamadas ao WASM no test60 (log `calls.json` do harness Node; uma passada inteira pela demo em
cada chamada, salvo cabeçalho):

| #     | Método                          | Para quê (código oficial)                                                                                                                          | Depende de resultado Python anterior?                                                                              |
| ----- | ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| 1     | `parseHeader`                   | cabeçalho                                                                                                                                          | não                                                                                                                |
| 2     | `listUpdatedFieldsNormal`       | catálogo de propriedades                                                                                                                           | não                                                                                                                |
| 3     | `listGameEventsNormal`          | catálogo de eventos                                                                                                                                | não                                                                                                                |
| 4     | `parseEventFrames` (lote de 45) | todos os eventos anunciados, numa passada                                                                                                          | sim (lista vem do nº 3)                                                                                            |
| 5     | `parseEventFrame player_death`  | eventos com X/Y/Z do jogador                                                                                                                       | não                                                                                                                |
| 6     | `parseEventFrame round_end`     | idem                                                                                                                                               | não                                                                                                                |
| 7     | `parsePlayerInfoFrame`          | jogadores                                                                                                                                          | não                                                                                                                |
| 8     | `parseTicksFrame` (grande)      | ticks com as propriedades do jogador                                                                                                               | sim (lista vem do nº 2)                                                                                            |
| 9     | `parseGrenadesFrame`            | granadas                                                                                                                                           | não                                                                                                                |
| 10–14 | `parseTicksFrame` (pequenos)    | estado de rounds (`_parse_round_state_transitions`, `parser.py:557`), times/economia/posição em ticks escolhidos (`parser.py:251`, `:321`, `:416`) | **sim**: o estado de rounds precisa dos jogadores (nº 7); os outros usam ticks que saem dos eventos já processados |

Consequência comprovada: as chamadas 1–3, 5–7 e 9 não dependem de nenhum resultado Python e
poderiam rodar em paralelo; 4 e 8 dependem só dos catálogos (2–3); 10–14 dependem do
processamento Python. Isso limita qualquer paralelismo de WASM ao que é mapeado na fase 5.

## 4. Onde o tempo vai (Lab 3.0, confirmado)

- test60: RUN 40,6 s = WASM 13,7 s (34 %) + Python 26,9 s (66 %).
- cache112: WASM 23,0 s (52 %) + Python 21,4 s.
- cProfile (código oficial dentro do Pyodide): `raw_evidence.field_coverage` 39 %
  (5 M chamadas a `_int`, 4,5 M a `_num`), `parser._parse_round_state_transitions` 22 %
  (`DataFrame.iterrows()` + `.at` por tick), `DataFrame.to_dict(orient="records")` 9 %,
  decodificação do shim 3 %, json 2 %.

## 5. Mapa de cópias, conversões e estruturas (código lido)

| Etapa                                   | O que acontece                                                                                                  | Necessário?                                                                        |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Leitura da demo                         | janela de 8 MiB via `FileReaderSync`, nunca a demo inteira                                                      | sim (já otimizado no Lab 2.0)                                                      |
| WASM → Python (GPF1)                    | colunas binárias decodificadas no shim para `DataFrame`                                                         | sim; já é binário                                                                  |
| `DataFrame` → `list[dict]` (`_records`) | uma `dict` por linha; no tick grande são centenas de milhares de linhas                                         | sim para o contrato oficial; a forma de construir (via `itertuples`) é o que custa |
| `field_coverage`                        | para cada propriedade: 4 passadas completas pelas linhas + `sorted()` de todos os ticks só para achar mín./máx. | **não**: uma passada por propriedade dá o mesmo resultado                          |
| `_parse_round_state_transitions`        | `iterrows()` cria uma `Series` por tick e `.at` faz lookup por tick                                             | **não**: listas de coluna dão os mesmos valores                                    |
| `copy.deepcopy(parsed)`                 | só com `include_parsed` (laboratório)                                                                           | só laboratório                                                                     |
| `json.dumps` do resultado               | saída final                                                                                                     | sim                                                                                |

## 6. Decisão de método para o Lab 4.0 (registrada antes dos experimentos)

O código oficial **não** é editado. As otimizações de Python são **cópias isoladas** em
`lab/parser-lab/accel/cs2pro_lab_accel.py`, instaladas em memória só quando o laboratório pede
(`LAB_ACCEL`). Os arquivos oficiais e os pinos SHA-256 continuam os mesmos; o
`browser-official:b251853d7de9edf4` não muda. Cada cópia precisa:

1. passar nos testes de propriedade contra a função oficial (valores, **tipos** e ordem);
2. dar zero diferença leaf a leaf na saída completa (test60 e cache112) contra a referência CPython;
3. ganhar ≥ 10 % no tempo total para ser aprovada.

## 7. Evidência ausente nesta fase

- Hardware físico com 1/16 CPUs, Safari real e macOS físico: não disponíveis (ver matriz).
- Medição de memória do processo do Chrome do dono (Gerenciador de Tarefas elevado): só por
  captura de tela enviada por ele, como no Lab 3.0.
