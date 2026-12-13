# CS2 PRO PARSER LAB 3.0 — fase 1: pesquisa técnica

Data: 2026-12-13. Fontes: código-fonte (clones rasos em `/tmp/research`, fora do repositório),
documentação oficial, issues, artigos e fóruns.

O que conta como evidência:

- código lido: arquivo e linha;
- número publicado: o valor e quem o publicou;
- medição nossa: a seção do `PARSER_LAB_3_OPTIMIZATION_REPORT.md`.

Nada aqui é resultado nosso se não estiver marcado como **medido no Lab 3.0**. Nenhum código
externo foi copiado para o repositório.

## Resumo do que a pesquisa mudou no plano

1. O próprio demoparser2 (o parser oficial) relata no `PARSE_SPEEDUP_BASELINE.md` (v0.42.2) uma
   **parse nativa de single-thread de 0,76 s** para a test_demo de 60,6 MB. No navegador, as 14
   chamadas WASM somam 13,7 s e a etapa RUN inteira dura 40,6 s (medido no Lab 3.0, fase 2).
   Portanto, o gargalo **não** é a leitura binária: é o código Python oficial rodando no Pyodide
   (fase 2, cProfile).
2. O código oficial não pode mudar (regra da missão). As alavancas legítimas ficam:
   - no **runtime**: GC do CPython, flags de compilação do WASM;
   - no **transporte**: shim e bridge;
   - na **arquitetura**: workers, isolamento, controle adaptativo.
3. Parsers alternativos muito mais rápidos existem, como o cs2parser (TypeScript + WASM), mas
   produzem **outro** modelo de dados. Trocar de parser quebraria a equivalência com o parser
   oficial por construção: **NOT APPLICABLE** como substituto.

## Repositórios obrigatórios

### 1. LaihoE/demoparser — MIT (é o parser oficial)

| Aspecto           | Evidência                                                                                                                                                                                                                                                                                                                                                         |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Arquitetura       | núcleo em Rust; bindings Python (PyO3), Node e WASM (wasm-bindgen). A consulta é declarativa: `parse_ticks(props)` e `parse_event(name)`, e cada chamada percorre a demo inteira                                                                                                                                                                              |
| Paralelismo       | rayon no 1º passe (`first_pass/frameparser.rs:132`) e no 2º passe por "full packet" (`parse_demo.rs:88,220,472`). Em `wasm32`, o rayon-core não tem threads e roda tudo na thread atual (comentário do nosso patch, `parse_demo.rs:522`)                                                                                                                     |
| Desempenho publicado | `PARSE_SPEEDUP_BASELINE.md`: test_demo (60,6 MB) com 0,764 s ST e 0,161 s MT, nativo e já com os speedups do upstream (#334); README: 749 MB/s num Ryzen 5900X com 12 núcleos (50 demos em paralelo)                                                                                                                                                    |
| Build WASM        | `src/wasm/Cargo.toml`: `wasm-opt = false`; nenhum `[profile.release]` com LTO no crate wasm (o `src/node/Cargo.toml` tem `lto = true`; o benchmark nativo usa `lto=true, codegen-units=1`)                                                                                                                                                                      |
| Para nós          | (a) **wasm-opt, LTO e `codegen-units = 1`** nunca foram aplicados ao WASM: experimento E. (b) **Threads WASM** (wasm-bindgen-rayon) poderiam trazer o ganho MT nativo de 3,4–3,8×, mas exigem COOP/COEP, SharedArrayBuffer e `--target web`, e a ponte síncrona do Python precisaria do WASM em memória compartilhada: experimento D/G |

### 2. osztenkurden/cs2parser — MPL-2.0 (TypeScript + WASM)

| Aspecto     | Evidência                                                                                                                                                                                                                                                       |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Arquitetura | leitor por eventos (`DemoReader`), entradas por caminho, Buffer, stream Node ou Web stream, `File`; Snappy em WASM; caminho rápido de entidades em C→WASM com lotes por pacote (`docs/performance.md`)                                                         |
| Workers     | `pipeline` opcional (`src/parser/entities/entityWorker.ts`): decodifica entidades num Web Worker em **lotes de 256 pacotes, no máximo 4 em voo**, com buffers devolvidos para reuso. "Lotes menores perdem mais com mensagens do que ganham em latência". Ganho publicado: 2,0 → 1,85 s numa demo de 259 MB |
| Benchmark de workers | `scripts/benchmark-workers.mjs`: faixas alinhadas a FullPacket; `clone`/`transfer` "duplicam a gravação por worker e podem esgotar a memória"; o armazenamento `shared` é o padrão                                                                       |
| Para nós    | técnicas de **lotes com backpressure e reuso de buffers**, e o alerta de que clonar a demo por worker esgota a memória. O parser em si é **NOT APPLICABLE** (outro modelo de dados; a licença MPL-2.0 exige cuidado com cópia de arquivos)                    |

### 3. hax0r31337/demoinfocs2_lite — BSD-3-Clause (Rust)

| Aspecto     | Evidência                                                                                                                                                                 |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Estratégia  | "decodifica só os campos pedidos de cada entidade", com pico de ~1,48 MB no gráfico massif do README; ~500 ms por demo de 30 min em single-thread ("~5× o demoinfocs-golang") |
| Para nós    | a **decodificação seletiva** é a técnica que já explica a velocidade do núcleo nativo. No nosso caso o núcleo Rust não é o gargalo (fase 2). **NOT APPLICABLE** como substituto (outro parser) |

### 4. Ze-Chr0ME/demo_lab — Electron, sem licença declarada no repositório

| Aspecto    | Evidência                                                                                                                                                         |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Estratégia | usa o **addon nativo** do demoparser2 (`src/lib/parser.js:7`, `demoparser2.win32-x64-msvc.node`) com patch próprio; processamento no PC, fora do navegador        |
| Para nós   | confirma que apps desktop evitam o WASM pela velocidade. Sem licença declarada: **nada reaproveitável**. **NOT APPLICABLE**                                       |

### 5. plbro/CS2-Analayzer — MIT (Vite + demoparser2 WASM)

| Aspecto    | Evidência                                                                                                                                                                                                                                                                            |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Estratégia | demoparser2 WASM próprio num Worker (`src/parser/worker.ts`); lê o arquivo **inteiro** (`file.arrayBuffer()`); `parseTicks(..., structOfArrays=true)`; o resultado volta com **transferables** (`build.ts:469`); erros de memória viram uma mensagem amigável ("feche outras abas") |
| Para nós   | (a) já fazemos melhor na entrada (streaming de 8 MiB, em vez da demo inteira). (b) A mensagem amigável de falta de memória é um bom padrão para o controle adaptativo (experimento H). **ALREADY IMPLEMENTED** (Worker, transferência binária)                                                     |

### 6. justinwilaby/sax-wasm — MIT

| Aspecto      | Evidência                                                                                                                                                                                                      |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Build        | `Cargo.toml`: `opt-level = 3`, `lto = "fat"`, `codegen-units = 1`, `panic = "abort"`, `strip`; `package.json`: **`wasm-opt -O4 --enable-bulk-memory --enable-simd --enable-sign-ext`**                       |
| Entrada      | streaming por `ReadableStreamDefaultReader` em blocos, sem acumular o documento                                                                                                                                |
| Para nós     | é a receita de build que o experimento E testa. A entrada em streaming já existe no nosso artefato (`streamCore`). `panic = "abort"` **não serve**: o nosso bridge depende de capturar panics (`errorKind: "panic"`) |

### 7. pyodide/pyodide — MPL-2.0

| Aspecto         | Evidência                                                                                                                                                                                                                                                                                                                                                                                       |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Memória         | memória linear WASM de 32 bits, limite prático de 2–4 GB; **nunca encolhe** (spec WebAssembly; proposta `memory-control`/`memory.discard`, ainda não padronizada, citada nas discussões do Wasmtime). Já confirmado nas medições do repositório                                                                                                                                                                                                                      |
| Inicialização   | `loadPyodide({_makeSnapshot, _loadSnapshot})` gera e carrega um snapshot de memória. A Cloudflare usa snapshots para cold start (~800 ms → ~50 ms com pacotes, segundo a documentação do workerd). No nosso caso a inicialização aquecida é de 4–7 s e a fria de 10–25 s (Lab 2.0) |
| Sync com JS     | `hoodmane/synclink` (prova de conceito do mantenedor): `Atomics.wait` com API ao estilo Comlink para chamadas síncronas de um worker a outro                                                                                                                                                                                                                                                       |

## Linhas de otimização (classificação)

| #  | Técnica                                                              | Fonte / evidência                                                                                                                                        | Compatibilidade com a nossa arquitetura                                                         | Complexidade | Risco                                                       | Ganho possível                                                                                       | Classe                                                                             |
| -- | -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | ------------ | ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| A1 | `wasm-opt -O2/-O3/-O4` (Binaryen) no artefato                       | Rust and WebAssembly book (code size); sax-wasm `-O4`; Binaryen Optimizer Cookbook                                                                       | total: pós-processamento do mesmo `.wasm`, sem mudar a glue                                      | baixa        | baixo (verificar exports e equivalência)                    | só sobre a parcela WASM (~34% da etapa RUN)                                                         | **HIGH**: testado, ver relatório                                                   |
| A2 | LTO fat + `codegen-units = 1`                                        | perf-book (Nethercote); o próprio benchmark nativo do demoparser                                                                                         | total (variáveis `CARGO_PROFILE_RELEASE_*` no build)                                             | baixa        | baixo                                                       | relatos de "alguns %" a 20%                                                                         | **HIGH**: testado                                                                  |
| A3 | SIMD 128 (`+simd128`)                                                | sax-wasm; documentação do wasm-bindgen                                                                                                                   | o código do parser não usa intrínsecos; só autovetorização. Todos os navegadores atuais têm SIMD | baixa        | baixo                                                       | incerto                                                                                              | **MEDIUM**: testado                                                                |
| A4 | Threads WASM (wasm-bindgen-rayon)                                    | wasm-bindgen-rayon (Mandelbrot 273 → 87 ms); MT nativo do demoparser 3,4–3,8×                                                                            | exige `--target web`, memória compartilhada, COOP/COEP e workers aninhados; a ponte é **síncrona** a partir do Python | alta | alto (isolamento quebra recursos de outra origem; Safari antigo) | até ~3× **na parcela WASM**, ou seja, até ~23% do total, nunca no Python                             | **MEDIUM**: não prototipado; custo-benefício documentado                           |
| B1 | Menos fronteiras JS/WASM (lotes)                                     | cs2parser (lotes de 256 pacotes)                                                                                                                        | já existe GPF1 + lote de eventos (46 → 1)                                                        | —            | —                                                           | —                                                                                                    | **ALREADY IMPLEMENTED**                                                            |
| B2 | Juntar chamadas de ticks (6 passadas → 1)                            | demoparser: cada chamada percorre a demo inteira                                                                                                         | exige um export Rust novo de múltiplas consultas; a semântica de linhas por conjunto de props precisa de prova | alta | médio (equivalência)                                      | até ~5 s das 13,7 s de WASM em test60                                                                | **MEDIUM**: não prototipado nesta missão (ver otimização)                          |
| C1 | Streaming de entrada                                                 | sax-wasm; cs2parser                                                                                                                                      | —                                                                                               | —            | —                                                           | —                                                                                                    | **ALREADY IMPLEMENTED** (janela de 8 MiB)                                          |
| C2 | Streaming de saída / incremental                                     | —                                                                                                                                                        | o código oficial guarda todas as linhas (comprovado em #630)                                      | —            | —                                                           | —                                                                                                    | **NOT APPLICABLE** sem mudar o código oficial                                      |
| D1 | Sub-worker WASM descartável (libera a memória sem GC)                | experimento de GC do #630 (−235 a −541 MiB); synclink; `Atomics.wait`                                                                                    | requer SharedArrayBuffer (COOP/COEP) para a ponte síncrona                                       | alta         | médio                                                       | ~−235 MiB no pico do renderer (cache112)                                                             | **MEDIUM**: análise documentada; protótipo depende de isolamento                   |
| D2 | Worker pool / dois parses em paralelo                                | —                                                                                                                                                        | cada parse ocupa ~1–1,7 GB; vários em paralelo multiplicam o pico                                | baixa        | alto em máquinas de 8 GB                                    | throughput só com núcleos e memória sobrando                                                          | **testado** (experimento G)                                                        |
| E1 | GC do CPython: `set_threshold(50000, …)` / `freeze()` / `disable()` | Talk Python ("20% faster", threshold 50.000 + freeze); Close.com; docs do `gc`                                                                           | total: muda só *quando* ciclos são coletados, nunca os resultados                                | baixa        | médio (memória, se houver muitos ciclos)                    | o cProfile mostra o código oficial dominado por alocação de objetos (5 M chamadas de `_int`)        | **HIGH**: testado                                                                  |
| E2 | `gc.collect()` depois de cada chamada                                | —                                                                                                                                                        | —                                                                                               | —            | —                                                           | —                                                                                                    | **ALREADY TESTED** (Lab 2.0: rejeitado)                                            |
| E3 | Snapshot de memória do Pyodide                                       | API `_makeSnapshot`/`_loadSnapshot`; Cloudflare workerd                                                                                                  | possível, mas o snapshot de um heap com pandas carregado pesa dezenas de MB e precisa ser invalidado a cada pin | média | médio (API privada `_`)                                     | só no aquecimento (−3 a −5 s por execução fria)                                                     | **LOW** (a inicialização não é o gargalo)                                          |
| F1 | Instância reaproveitada / `fresh` / `bounded`                        | —                                                                                                                                                        | —                                                                                               | —            | —                                                           | —                                                                                                    | **ALREADY TESTED** (#630 e Lab 2.0)                                                |
| F2 | Alocador alternativo no Rust (ex.: `talc`, `lol_alloc`)              | documentação dos crates; o tamanho importa mais que a velocidade                                                                                          | troca o alocador global do WASM; o pico da instância (200–250 MB) vem dos dados, não da fragmentação | média | médio                                                     | pequeno e incerto                                                                                    | **LOW**                                                                            |
| G1 | Parser alternativo (cs2parser, demoinfocs2_lite)                     | os próprios repositórios                                                                                                                                 | outro modelo de dados                                                                           | —            | quebra a equivalência                                       | —                                                                                                    | **NOT APPLICABLE**                                                                 |
| H1 | Controle adaptativo (estimativa de memória, recusa controlada)       | CS2-Analayzer (mensagem de falta de memória); `navigator.deviceMemory`; o nosso orçamento de memória                                                     | frontend do laboratório                                                                         | baixa        | baixo                                                       | evita travar o navegador                                                                             | **HIGH**: implementado no laboratório                                              |
| I1 | Trocar o Pyodide por outro runtime Python em WASM                    | —                                                                                                                                                        | o pandas e o código oficial precisam do CPython; não há alternativa madura com pandas no navegador | —            | —                                                           | —                                                                                                    | **NOT APPLICABLE**                                                                 |

## Problema do Chrome (pesquisa)

| Hipótese                         | Evidência externa                                                                                                                                                                                                                                                                                                                         |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| EcoQoS / modo de eficiência      | O Windows reduz a prioridade, pode baixar a frequência e prefere núcleos E em CPUs híbridas para processos EcoQoS (WindowsForum; Microsoft Q&A). O Chromium usa EcoQoS para regular abas de fundo (blog do Chromium via Neowin). Usuários relatam que o modo volta sozinho depois de desligado (Microsoft Q&A) |
| Abas e extensões concorrentes    | testes de terceiros com 30 abas mostram o Edge à frente (dev.to, "Chrome vs Edge 2026"); o Chrome não tem o "sleeping tabs" do Edge ligado por padrão                                                                                                                                                                                     |
| Mesmo V8                         | o Edge usa o mesmo motor V8; diferenças grandes de JS puro (4×) não se explicam pelo motor                                                                                                                                                                                                                                                |

Conclusão da pesquisa: a hipótese mais provável é **agendamento (EcoQoS e concorrência)**, e não
o V8 nem o WASM. Os testes da fase 6 foram desenhados para separar essas causas.

## Fontes

- https://github.com/LaihoE/demoparser — `PARSE_SPEEDUP_BASELINE.md`, `src/parser/src/parse_demo.rs`, `src/wasm/Cargo.toml`
- https://github.com/osztenkurden/cs2parser — `docs/performance.md`, `src/parser/entities/entityWorker.ts`
- https://github.com/hax0r31337/demoinfocs2_lite — README, `Cargo.toml`
- https://github.com/Ze-Chr0ME/demo_lab — `src/lib/parser.js`
- https://github.com/plbro/CS2-Analayzer — `src/parser/worker.ts`, `vendor/demoparser2/BUILD.md`
- https://github.com/justinwilaby/sax-wasm — `Cargo.toml`, `package.json`
- https://github.com/pyodide/pyodide e discussões #4706 e #4725
- https://rustwasm.github.io/book/reference/code-size.html
- https://nnethercote.github.io/perf-book/build-configuration.html
- https://github.com/WebAssembly/binaryen/wiki/Optimizer-Cookbook
- https://github.com/RReverser/wasm-bindgen-rayon
- https://web.dev/articles/webassembly-threads
- https://github.com/hoodmane/synclink (via a lista de discussão do pyodide)
- https://mkennedy.codes/posts/python-gc-settings-change-this-and-make-your-app-go-20pc-faster/
- https://making.close.com/posts/taming-the-python-gc/
- https://docs.python.org/3/library/gc.html
- https://windowsforum.com/news/why-chrome-feels-slow-on-windows-11-efficiency-mode-explained.399997/
- https://learn.microsoft.com/en-us/answers/questions/5773616/how-do-i-disable-efficiency-mode-in-chrome
- https://www.neowin.net/amp/google-chrome-claims-it-saved-users-over-10000-hours-including-on-windows-11/
- https://bytecodealliance.github.io/zulip-archive/stream/217126-wasmtime/topic/Releasing.20memory.20with.20custom.20allocators.html
- https://developers.cloudflare.com/changelog/2025-12-08-python-cold-start-improvements
