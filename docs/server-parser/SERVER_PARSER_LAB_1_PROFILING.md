# CS2 PRO — Server Parser Lab 1.0 — Fase 2: profiling

## Ferramentas

| Ferramenta                                            | Uso                                                                                                                                  | Por que esta                                                                                        |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------- |
| `tools/stage_timer.py` (próprio)                      | Mede o tempo de cada função de etapa do parser e de cada chamada nativa do demoparser2 (`native.*`), mais o RSS ao fim de cada etapa | Mede o caminho de produção sem instrumentar o Rust. Não exige ferramenta paga nem acesso à produção |
| `os.wait4` (rusage)                                   | CPU user/sys e pico de RSS (`ru_maxrss`) do processo filho                                                                           | Valor do kernel, sem amostragem                                                                     |
| Amostrador de RSS a cada 50 ms (`/proc/<pid>/status`) | Linha do tempo de memória, para localizar o pico                                                                                     | —                                                                                                   |
| cProfile                                              | Usado na exploração inicial do caminho Python                                                                                        | Biblioteca padrão                                                                                   |
| py-spy, Memray, Pyinstrument, line_profiler           | Avaliados (`SERVER_PARSER_LAB_1_RESEARCH.md`). Não foram necessários: o stage timer + RSS já localizaram os pontos quentes           | Evitar dependência nova                                                                             |

**Limite do stage timer:**

- Para medir as chamadas nativas, o `DemoParser` é embrulhado num proxy.
- O catálogo de capacidades inspeciona o objeto, por isso a saída de uma execução _com_ stage timer difere na seção do catálogo.
- Execuções com stage timer servem **só para tempo**. Toda equivalência usa execuções sem stage timer.

## Perfil por etapa — demo de 112 MB (de_cache), 2 vCPU, máquina ociosa

Tempos em segundos. O número de chamadas está entre parênteses. As etapas são aninhadas, então as linhas não somam.

| Etapa                                                    | Motor A            | Motor B final (B1–B6) |
| -------------------------------------------------------- | ------------------ | --------------------- |
| total do filho (parede)                                  | 40,66              | 13,69                 |
| parse (`parse_demo_file`)                                | 34,80              | 12,11                 |
| escrita do resultado (`_write`)                          | 5,67               | 1,36                  |
| `py.extract_raw_material`                                | 29,39 (1)          | 8,28 (1)              |
| `native.parse_event`                                     | **21,46 (46)**     | 0,89 (2)              |
| `native.parse_events` (lote)                             | —                  | 0,80 (1)              |
| `py.build_raw_evidence`                                  | 4,28 (1)           | 2,76 (1)              |
| `native.list_updated_fields`                             | 3,26 (1)           | 3,07 (1)              |
| `py.field_coverage`                                      | 2,69 (3)           | 1,30 (3)              |
| `py._parse_grenades`                                     | 2,59 (1)           | 1,70 (1)              |
| `py._records`                                            | 2,49 (51)          | 1,40 (51)             |
| `native.parse_ticks`                                     | 1,91 (3)           | 1,91 (3)              |
| `py.build_forensic_contract_v2`                          | 1,13 (1)           | 0,99 (1)              |
| `native.parse_grenades`                                  | 0,86 (1)           | 0,83 (1)              |
| `py._parse_round_economy` / `_sides` / `_end_game_phase` | 0,48 / 0,47 / 0,44 | 0,46 / 0,46 / 0,45    |
| pico de RSS                                              | 1.341 MiB          | 994 MiB               |

Execuções brutas: `afinal_cache112_stages.rec` e `bfinal_cache112_stages.rec`, mantidas fora do repositório.

**Medição descartada:** um perfil de B tirado enquanto a verificação de equivalência rodava em paralelo mostrou `list_updated_fields` em 5,9 s. Era disputa de CPU, por isso foi refeito com a máquina ociosa.

## Leitura

1. **Gargalo principal de A:** 46 chamadas `parse_event`, cada uma uma passada completa pela demo. São 21,5 s, 53% da parede.
   - B troca por 1 chamada em lote + 2 individuais (`player_death` com posição, e `round_end`/fase de jogo). Fica em 1,7 s.
2. **Gargalos que sobram em B:**
   - `list_updated_fields`: 3,1 s, uma passada só para inventário de campos;
   - `build_raw_evidence`: 2,8 s;
   - `parse_ticks`: 1,9 s;
   - `parse_grenades` + registros: 1,7 s.
   - Nenhum desses tem substituto que preserve a saída sem alterar o demoparser2 (`SERVER_PARSER_LAB_1_RESEARCH.md`, T10/T11).
3. **CPU:**
   - A usa 1,33–1,55 vCPU em média nos 2 vCPU (CPU/parede por execução no benchmark): o demoparser2 é multithread.
   - B fica em 1,19–1,41: a parte serial em Python pesa mais quando as passadas nativas caem. O ganho vem de fazer menos trabalho, não de paralelizar mais.
4. **Memória:**
   - O pico acontece logo depois de `_parse_grenades`, quando os registros de ticks e os registros de granadas existem juntos.
   - Nas demos grandes, as granadas são ~87% do resultado (651 mil linhas na demo de 112 MB; 104 MB dos 120 MB do JSON).
   - Por isso B5/B6 (compartilhar strings e números repetidos) atacam esse ponto. Detalhes em `SERVER_PARSER_LAB_1_MEMORY.md`.
