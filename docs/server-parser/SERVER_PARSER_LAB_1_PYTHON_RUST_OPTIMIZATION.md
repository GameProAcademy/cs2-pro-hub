# CS2 PRO — Server Parser Lab 1.0 — Fase 4: otimizações Python/Rust

Motor B = cópia byte a byte do parser oficial em `4f7466ec` (`lab/server-parser/engine_a/`) mais as
cinco mudanças abaixo, em `lab/server-parser/engine_b/`.

O que não foi alterado:
- **Rust:** a dependência continua sendo `demoparser2==0.42.2`, sem fork e sem recompilação.
- **Fora de `lab/` e `docs/`:** nenhum arquivo foi alterado.

## Mudanças

| ID | Arquivo | O que muda | Por que preserva a saída | Prova |
| --- | --- | --- | --- | --- |
| **B1** | `parser.py` (`_prefetch_plain_event_frames`, `extract_raw_material`) | Os eventos simples saem de **uma** chamada `parse_events([...])` em vez de uma `parse_event` por evento, e cada uma era uma passada completa pela demo. `player_death` mantém a chamada própria, que pede X/Y/Z. | No demoparser2 0.42.2 as duas funções rodam o mesmo `parse_demo` e montam frames com colunas ordenadas (`lib.rs` ~665–786 e 1094–1210). Se o lote falhar por qualquer motivo, `_reraise_non_demo_failure` é aplicado e o caminho antigo roda evento a evento. | `tools/verify_records.py` compara cada frame do lote com a conversão de referência. Saída final idêntica em todas as demos (`SERVER_PARSER_LAB_1_EQUIVALENCE.md`). |
| **B1b** | idem | Evento pedido e ausente do lote → `[]` | Evento com 0 linhas some do lote; `parse_event` devolve `[]` no mesmo caso (`NoEvents`). Um erro de conversão derruba o lote inteiro, que então cai no fallback. | O shadow check chama `parse_event` real para cada evento ausente e exige `[]`. |
| **B2** | `raw_evidence.py` (`_range`, `field_coverage`) | min/max numa passada; tick convertido uma vez por linha | Mesmo conjunto de valores, mesma ordem, mesmos min/max | saída idêntica |
| **B3** | `parser_child.py` (`_dump_streaming`) | Resultado escrito em pedaços com `json.dumps` (encoder C) em vez de `json.dump` (encoder Python) | Mesmos separadores, `ensure_ascii=False`, `allow_nan=True`; dicts e listas aninhadas recursivos | `tools/test_stream_writer.py`: 200 estruturas aleatórias, 0 diferenças; saída idêntica em todas as demos |
| **B4** | `forensic_audit.py` (`deterministic_digest`) | Listas > 4096 itens alimentam o SHA-256 em lotes | Mesmos bytes no hash (`[`, itens separados por `,`, `]`; `sort_keys`, separadores compactos) | `tools/test_stream_digest.py`: 47 casos, incluindo o tipo de erro, 0 diferenças |
| **B6** | `parser.py` (`_fast_column_values`) | Nas colunas numéricas (int/uint/float), números iguais passam a ser um único objeto compartilhado. Zero e NaN ficam fora | Valores, tipos e ordem iguais. O zero fica fora porque `0.0 == -0.0`, e o NaN porque `NaN != NaN`. | `tools/test_fast_records.py` (300 casos, 0 diferenças; a mutação que remove a proteção do zero dá 61 diferenças). Verificação sombra e equivalência 28/28 com o motor final. Pico −3,4% a −6,8% em relação a B1–B5 (`SERVER_PARSER_LAB_1_MEMORY.md`) |
| **B5** | `parser.py` (`_fast_records`, `_fast_column_values`) | Registros montados coluna a coluna (`tolist` + `zip`) em vez de `DataFrame.to_dict("records")`. Strings iguais são compartilhadas. | Só para dtypes comprovados: numpy `b/i/u/f` e `StringDtype` com `na_value` NaN. Exige colunas únicas e `type(frame) is DataFrame`. Qualquer outro caso usa `to_dict`. | O shadow check compara cada lista com `to_dict`, estritamente: tipos, NaN e −0.0. |

## Efeito por etapa (cache112, 112 MB, 2 vCPU, máquina ociosa, runs com stage timer — só tempo)

| Etapa | A | B final |
| --- | --- | --- |
| leitura de eventos: 46 × `parse_event` → 1 `parse_events` + 2 `parse_event` | 21,46 s | 1,69 s |
| `field_coverage` | 2,69 s | 1,30 s |
| `_records` (51 chamadas) | 2,49 s | 1,40 s |
| escrita do resultado | 5,67 s | 1,36 s |
| `list_updated_fields`, `parse_ticks`, `parse_grenades` nativos (inalterados) | 3,26 / 1,91 / 0,86 s | 3,07 / 1,91 / 0,83 s |

Detalhe completo em `SERVER_PARSER_LAB_1_PROFILING.md`.

O resultado ponta a ponta medido por rodadas está em `SERVER_PARSER_LAB_1_FINAL_REPORT.md`.

## Testado e não adotado

- **`MALLOC_ARENA_MAX` / `MALLOC_TRIM_THRESHOLD_`:**
  - ARENA_MAX=2: −6% de pico;
  - ARENA_MAX=1: tempo pior.
  - Ganho pequeno, e exigiria configuração nova no Railway.

## Não feito (com motivo)

- **Juntar as leituras `parse_ticks`:** os frames mudam de formato. Exigiria provar equivalência domínio a domínio, para ganho ≤ ~1 s.
- **Rust (fork do demoparser2, SIMD, LTO):** a missão proíbe substituir o parser.
