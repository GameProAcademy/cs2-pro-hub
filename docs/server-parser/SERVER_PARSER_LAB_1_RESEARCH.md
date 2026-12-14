# CS2 PRO — Server Parser Optimization Lab 1.0 — Fase 1: pesquisa externa

Data: 2026-12-13. Pesquisa feita em documentação oficial, código-fonte, issues e READMEs/benchmarks
públicos, em inglês e português. Cada técnica traz a fonte, o que a fonte afirma, como se aplica
ao nosso parser e o que o experimento no laboratório mostrou.

**Regra de leitura:**
- "resultado publicado" é o que a fonte diz, no ambiente dela;
- "resultado no nosso parser" é o que foi medido aqui, em demo real e com A × B byte a byte;
- um não substitui o outro.

Classificação: HIGH / MEDIUM / LOW POTENTIAL · ALREADY IMPLEMENTED · ALREADY TESTED · NOT APPLICABLE · UNSAFE.

## 1. Projetos analisados

| Projeto | O que foi lido | Relevância |
| --- | --- | --- |
| [LaihoE/demoparser](https://github.com/LaihoE/demoparser) (MIT) | código da tag `v0.42.2` (`src/python/src/lib.rs`: `parse_event`, `parse_events`, `series_from_event`, `series_from_multiple_events`); README; issue #154 | **É a nossa dependência.** A leitura do código provou que `parse_events` devolve os mesmos frames de `parse_event` numa só passada (seção 2, T1) |
| [markus-wa/demoinfocs-golang](https://github.com/markus-wa/demoinfocs-golang) (MIT) | README/benchmarks | Publica 0,89 s por demo e 2,06 s para 8 demos concorrentes (i7-6700k, demo CS:GO de 85 mil frames). Arquitetura por eventos (handlers) numa passada. Trocar de parser está fora do escopo |
| [saul/demofile-net](https://github.com/saul/demofile-net) (MIT) | README, issue #57 (desempenho) | O autor relata ~1,5 s por demo de 1 h em leitura única, com parsing multithread opcional. Mesma lição: **uma passada, vários consumidores** |
| [osztenkurden/cs2parser](https://github.com/osztenkurden/cs2parser) | README | Parser em TypeScript com leitura em stream de arquivos. Referência para o Browser Parser, não para o servidor |
| [plbro/CS2-Analayzer](https://github.com/plbro/CS2-Analayzer) | README | Ferramenta de análise; nenhuma técnica de parsing nova encontrada |
| [skadistats/clarity](https://github.com/skadistats/clarity) (BSD-3) | README | Parser Java (Dota/CS) baseado em processadores registrados numa única passada: mesmo princípio de T1 |
| [awpy](https://github.com/pnxenopoulos/awpy) | código de `awpy.demo` | Usa demoparser2 e chama `parse_events` com a lista de eventos, não `parse_event` um a um |
| py-spy, Memray, cProfile, Pyinstrument, line_profiler | documentação | Ferramentas avaliadas na fase 2 (`SERVER_PARSER_LAB_1_PROFILING.md`) |
| rayon, criterion, flamegraph, wasmtime | documentação | Relevantes só se o Rust do demoparser2 fosse alterado: fora do escopo (seção 3) |
| polars, Arrow, NumPy | código do pandas 3.1.1 (`pandas/core/methods/to_dict.py`) | Base da técnica T5 |
| CPython `json` | issue [#56343 / bpo-12134](https://github.com/python/cpython/issues/56343) | Base da técnica T3 |
| glibc malloc | [Heroku: tuning glibc memory](https://devcenter.heroku.com/articles/tuning-glibc-memory-behavior), bpo-33444 | Base do experimento T7 |
| PGMQ | [docs Supabase](https://supabase.com/docs/guides/queues/pgmq), [pgmq](https://github.com/pgmq/pgmq) | Fila: `read(vt, qty)`, `read_with_poll`, `set_vt` (seção 4) |
| Railway | [preços](https://docs.railway.com/pricing/plans): US$ 20 / vCPU / mês, US$ 10 / GB / mês, cobrança por minuto | Estimativa de custo (`SERVER_PARSER_LAB_1_FINAL_REPORT.md`) |

Licenças: nenhum código de terceiros foi copiado. As técnicas aplicadas usam só a API pública do
demoparser2 (MIT) e a biblioteca padrão do Python.

## 2. Técnicas e resultado no nosso parser

| # | Técnica | Fonte | Resultado publicado | Compatibilidade / risco | Resultado no nosso parser | Classe |
| --- | --- | --- | --- | --- | --- | --- |
| T1 | **Uma passada para todos os eventos** (`parse_events([...])` em vez de N × `parse_event`) | demoparser `lib.rs` v0.42.2; awpy | Não há número publicado. O código mostra que as duas funções rodam o mesmo `Parser::parse_demo` (uma passada completa por chamada) e o mesmo agrupamento de colunas ordenadas | Mesmos frames: as colunas são ordenadas nas duas funções. Um evento com 0 linhas some do lote, enquanto `parse_event` devolve `[]` (`NoEvents`). Qualquer outro erro de conversão derruba o lote inteiro (`?`) e cai no caminho antigo | 44/44 frames iguais na demo de 112 MB; eventos: 21,8 s → 0,56 s. Implementado como **B1/B1b**, com fallback exato. Ganho total na seção 2 do relatório final | **HIGH → IMPLEMENTADO** |
| T2 | Faixa min/max numa passada e conversão do tick uma vez por linha | — (análise do nosso código) | — | Inteiros têm ordem total: min/max = pontas do sort | `field_coverage` 3,2 s → 1,4 s (112 MB). **B2** | MEDIUM → IMPLEMENTADO |
| T3 | **Encoder JSON em C em vez do encoder Python do `json.dump`** | bpo-12134: no CPython, `json.dump` usa o encoder em Python puro; só `json.dumps` usa o encoder em C | "dumps é muito mais rápido que dump" | `dumps` inteiro dobra a memória no fim. Escrita em pedaços com o encoder C mantém os mesmos bytes e memória limitada | escrita do resultado 3,5 s → ~1,2 s; bytes iguais; teste aleatório com 200 casos. **B3** | HIGH → IMPLEMENTADO |
| T4 | Hash em stream (sem serializar a lista inteira numa string) | — (análise do nosso código) | — | Mesmos bytes alimentam o SHA-256 | −245 MiB de pico transitório (112 MB). **B4** | HIGH (memória) → IMPLEMENTADO |
| T5 | Registros coluna a coluna (`tolist` + `zip`) em vez de `to_dict(orient="records")`, com strings iguais compartilhadas | pandas 3.1.1 `to_dict.py` (records boxa cada valor de colunas de extensão); gist "dict(zip())" | gist: conversão linha a linha mais rápida que `to_dict` | Só para tipos comprovados: bool/int/uint/float do numpy e `StringDtype(na_value=nan)`. Qualquer outro tipo volta ao `to_dict`. Verificação sombra compara cada frame | 2× mais rápido nos frames grandes; −~100 MiB no pico. **B5** | MEDIUM → IMPLEMENTADO |
| T5b | Compartilhar números repetidos (mesma ideia de interning de strings, aplicada a int/float) | — (análise do nosso código: 87% do resultado são amostras de granada com posições e ticks repetidos) | — | `0.0 == -0.0` e `NaN != NaN`: zero e NaN ficam fora | −3,4% a −6,8% de pico em relação a B1–B5; +0,2 a +5,3 s de tempo (`SERVER_PARSER_LAB_1_MEMORY.md`). **B6** | MEDIUM → IMPLEMENTADO |
| T6 | Streaming / leitura incremental da demo | demofile-net, cs2parser (stream) | — | O demoparser2 faz **mmap** do arquivo (`self.mmap`). Não há API de stream no Python 0.42.2. As páginas lidas do mmap contam no RSS, mas são do cache do arquivo | Não aplicável sem trocar o parser (`SERVER_PARSER_LAB_1_STREAMING.md`) | NOT APPLICABLE |
| T7 | `MALLOC_ARENA_MAX` / `MALLOC_TRIM_THRESHOLD_` | Heroku; bpo-33444 | Menos RSS em processos multithread | Variável de ambiente; não muda a saída | ARENA_MAX=2: −6% de pico; ARENA_MAX=1: −5% e +18% de tempo. Ganho pequeno: não promovido (exigiria mudar configuração do Railway, fora do escopo de "não alterar config simultaneamente") | LOW → TESTADO |
| T8 | jemalloc / mimalloc via `LD_PRELOAD` | discussões CPython | Menos fragmentação | Mudaria a imagem (pacote do sistema) | Não testado: exige nova dependência de sistema na imagem | LOW |
| T9 | Paralelismo interno (threads do Rust) | rayon (demoparser2 já usa) | — | Já ativo: CPU/parede ≈ 1,5 em 2 vCPU | Já implementado na dependência | ALREADY IMPLEMENTED |
| T10 | Juntar as 3 leituras `parse_ticks` (amostra, lados, economia) numa | demoparser | — | Pedidos diferentes (props e ticks): o frame junto teria outro formato. Exige provar equivalência por domínio | Não implementado. Ganho máximo ~1 s em 112 MB | MEDIUM, não feito |
| T11 | `list_updated_fields` (3,2 s, uma passada só para descobrir campos) | demoparser | — | Saída entra no catálogo de capacidades (RAW). Não há substituto equivalente | Mantido | NOT APPLICABLE |
| T12 | Free-threaded Python (3.13t/3.14t) | CPython | — | pandas/numpy/demoparser2 sem wheels comprovadas para free-threading no lock; mudaria o runtime | Não testado | UNSAFE |
| T13 | Cython / reescrever o código Python em Rust (PyO3) | — | — | Mudança de arquitetura; o código Python restante é < 25% do tempo após B1–B5 | Não feito | LOW |
| T14 | Concorrência entre demos (vários jobs por réplica) | demoinfocs (8 demos concorrentes) | 8 demos em 2,06 s × 0,89 s uma | Limitada pela RAM (pico por job) e pelo laço serial do worker | Medido em `SERVER_PARSER_LAB_1_CONCURRENCY.md` | MEDIUM |
| T15 | PGMQ: `read(qty>1)`, `read_with_poll`, `set_vt` | PGMQ docs | — | O worker usa a ponte (`claim`), não lê a PGMQ direto. Mudar a fila está fora do escopo | `SERVER_PARSER_LAB_1_QUEUE_THROUGHPUT.md` | NOT APPLICABLE (nesta missão) |

## 3. Linhas de pesquisa sem aplicação nesta missão

- **Rust:** zero-copy, SIMD, arena, buffer pools, LTO e codegen-units. Valeriam para o código do demoparser2, que a missão proíbe trocar ou recompilar.
  - O Lab 3.0 (PR #633) mediu essas técnicas no WASM do mesmo parser: ganho ≤ 9% da parcela WASM.
  - O ganho grande aqui veio de **não repetir passadas** (T1), não de acelerar cada passada.
- **Descompressão paralela, LZ4, Zstd e Snappy:** a demo CS2 não é recomprimida pelo pipeline. Os pacotes internos usam Snappy, decodificado dentro do demoparser2.
- **Memory mapping próprio:** o demoparser2 já faz mmap.
