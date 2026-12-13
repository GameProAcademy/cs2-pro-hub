# CS2 PRO PARSER LAB 4.0 — fase 1: pesquisa técnica (2026-12-13)

Complementa `PARSER_LAB_3_RESEARCH.md` (wasm-opt, LTO, SIMD, GC do CPython, prioridade de aba
inativa, transferables — itens já testados e não repetidos aqui). Cada item diz se virou
experimento e o resultado; "não testado" está escrito assim.

Legenda de licença: todas as técnicas abaixo são do próprio CPython/pandas/Emscripten/Rust
(licenças PSF, BSD-3, MIT/Apache-2.0) ou do nosso código; nenhuma exige serviço pago.

## A. Python (onde estão 66 % do tempo no test60)

| # | Fonte | Técnica | Compatibilidade | Benefício esperado | Risco | Complex. | Experimento |
| - | ----- | ------- | --------------- | ------------------ | ----- | -------- | ----------- |
| A1 | código oficial `raw_evidence.field_coverage` (leitura própria) + documentação do CPython (`min`/`max`/list comprehension em C) | trocar 4 passadas + `sorted()` por uma extração de coluna por propriedade e `min()`/`max()` nativos; caminho rápido para `type(v) is int`/`float` antes dos helpers oficiais | CPython 3.12 e 3.14 (Pyodide) | alto (39 % do Python no cProfile) | médio: tipos/ordem/exceções precisam ser idênticos | baixa | **E-PY-1 / E-PY-1b — feitos** |
| A2 | documentação do pandas (`DataFrame.iterrows` cria uma `Series` por linha e perde dtypes) | ler colunas com `.tolist()` uma vez e iterar listas | pandas 3.0.2 (Pyodide) e 3.1.1 (CPython) | alto em `_parse_round_state_transitions` (22 %) | médio: o upcast de `iterrows` precisa dar os mesmos valores depois de `_state_int`/`_state_bool` | baixa | **E-PY-2 — feito** |
| A3 | código-fonte do pandas 3.1.1 (`pandas/core/methods/to_dict.py`, ramo `records`) | reconstruir `to_dict(orient="records")` a partir das colunas, com a mesma regra de `maybe_box_native` | idem | médio (9 %) | médio: semântica de colunas sem rótulo/duplicadas e de dtypes de extensão difere entre versões do pandas | média | **E-PY-3 / E-PY-3b — feitos** |
| A4 | pandas: `StringDtype("python")` guarda um `ndarray` de objetos (`_ndarray`); no Pyodide não há pyarrow | `tolist()` do array de apoio em vez de iterar o `ExtensionArray` elemento a elemento | só quando `storage == "python"` (Pyodide); no CPython com pyarrow o caminho oficial continua | médio no Pyodide (1,3 M `__getitem__` no perfil) | baixo: os objetos são os mesmos | baixa | **E-PY-3b — feito** |
| A5 | — | trocar `list[dict]` por numpy/polars/pyarrow em todo o pipeline | exige mudar o contrato oficial | alto | **alto**: muda o motor A também | alta | **Não aplicável** sem trocar o parser oficial (proibido) |
| A6 | Lab 3.0 | `gc.freeze()` / limiares do GC | — | — | — | — | já rejeitado no Lab 3.0 (< 3 %) |
| A7 | docs do CPython (`sys.intern`, `__slots__`) | reduzir memória de dicts repetidos | exigiria outra estrutura de linha | baixo | alto | média | não testado (mudaria tipos visíveis) |

## B. Rust / WASM

| # | Fonte | Técnica | Situação |
| - | ----- | ------- | -------- |
| B1 | Lab 3.0 | `wasm-opt -O2..-O4`, LTO, SIMD | rejeitados no Lab 3.0 (WASM é 34 % do total; o melhor deu −0,3 % do total) |
| B2 | <https://github.com/RReverser/wasm-bindgen-rayon> | Rayon dentro do WASM via Web Workers + `SharedArrayBuffer` | exige `+atomics,+bulk-memory`, `build-std` com Rust **nightly**, alvo `--target web` e isolamento de origem cruzada (COOP/COEP). Ver fase 5 |
| B3 | <https://emscripten.org/docs/porting/pthreads.html> | pthreads do Emscripten | o Pyodide 314.0.8 é construído **sem** `-pthread`; um módulo com threads precisaria de um Pyodide reconstruído com `-pthread` e memória compartilhada (relato prático em <https://yosefk.com/blog/enabling-c-threads-in-a-python-wasm-environment.html>). Fora do orçamento e do escopo de "não reescrever o parser" |
| B4 | código do demoparser2 0.42.2 | uma passada por chamada; `parse_events` já aceita vários eventos | o lote de 45 eventos já existe (Lab 2.0). Juntar `parse_ticks` grandes com `parse_grenades` numa passada exigiria um export Rust novo → fase 6 |

## C. Paralelismo no navegador

| # | Fonte | Técnica | Situação |
| - | ----- | ------- | -------- |
| C1 | <https://web.dev/articles/wasm-threads> / Emscripten | memória compartilhada + Atomics | exige COOP/COEP; a página do laboratório não tem esses cabeçalhos e o app oficial também não. Regra da missão: não usar SAB sem isolamento correto |
| C2 | arquitetura própria (Lab 3.0) | 2 parses simultâneos em Workers separados | medido no Lab 3.0: vazão ×1,85, memória ×2 |
| C3 | mapa de dependências (auditoria §3) | executar as chamadas WASM independentes em outro Worker enquanto o Python processa | possível **sem** SAB só se o Python não precisar esperar sincronamente; a ponte é síncrona (`FileReaderSync`/chamadas diretas). Ver fase 5 |

## D. Memória e medição

| # | Fonte | Técnica | Situação |
| - | ----- | ------- | -------- |
| D1 | <https://developer.mozilla.org/docs/Web/API/Performance/measureUserAgentSpecificMemory> | memória total da página, incluindo Workers | só em páginas com isolamento de origem cruzada (COOP+COEP). Sem isso, usamos RSS da árvore de processos (Linux, Playwright) e o heap do Pyodide (`HEAP8.length`) |
| D2 | Lab 2.0/3.0 | heap do Pyodide limitado por patch pinado | já em uso |

## E. Chrome em segundo plano

| # | Fonte | Fato | Consequência |
| - | ----- | ---- | ------------ |
| E1 | <https://groups.google.com/a/chromium.org/d/topic/blink-dev/8xpEA-iNHwg> | o Chrome estende o *throttling* de segundo plano a dedicated workers | o parse no Worker também é afetado quando a aba fica oculta |
| E2 | <https://developer.chrome.com/blog/freezing-on-energy-saver> | desde o Chrome 133, abas em segundo plano com uso intenso de CPU podem ser **congeladas** quando a Economia de energia está ativa | confirma o que o Lab 3.0 mediu (aba inativa ~4× mais lenta) e mostra o risco de congelamento com bateria baixa; a resposta certa é avisar e medir, não burlar |
| E3 | <https://developer.chrome.com/blog/background_tabs> | a flag `--disable-background-timer-throttling` existe para testes | só usamos em CI/automação, nunca para usuários (regra da missão) |

## F. Comunidade (HN / blogs) — o que confirma a direção

| Fonte | O que diz | Uso aqui |
| ----- | --------- | -------- |
| LWN, "Pyodide: Python for the browser" (<https://lwn.net/SubscriberLink/855875/25b1611bb7e4c9a4/>) | desempenho do Pyodide vai de quase nativo a 3–5× mais lento, conforme o benchmark | coerente com o Lab 3.0: Python puro (laços) é onde o Pyodide mais perde, então cortar laços Python é o maior ganho |
| roadmap do Pyodide (<https://pyodide-ryanking13.readthedocs.io/en/latest/project/roadmap.html>) | o mesmo intervalo de 3–5× entre benchmarks | idem |
| comentário no HN (<https://hn.svelte.dev/item/33782010>) | ~25× mais lento que o nativo num simulador em Python puro | relato isolado, não medido aqui; só reforça a direção |
| blog de profiling do Pyodide (<https://rfong.github.io/rflog/2021/07/22/pyodide>) | list comprehension em Python puro foi muito mais lenta que a operação vetorizada do numpy | mesma conclusão de A1–A4 |

A busca incluiu Reddit e não retornou resultado relevante; Stack Overflow não foi pesquisado
separadamente (as respostas sobre `iterrows`/`to_dict` remetem à documentação do pandas, usada
em A2/A3). Nenhuma fonte paga foi usada.
