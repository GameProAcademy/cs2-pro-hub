# CS2 PRO PARSER LAB 3.0 — fase 0: auditoria do estado real (2026-12-13, 13:05 BRT)

Fatos verificados nesta data; as fontes estão entre parênteses. "Comprovado" quer dizer lido no
GitHub, no Railway ou no código. Nada aqui foi inferido de documentos antigos sem nova conferência.

## GitHub (`gh api`, repositório **público** `GameProAcademy/cs2-pro-hub`)

| Item              | Estado                                                                                                     |
| ----------------- | ---------------------------------------------------------------------------------------------------------- |
| `main`            | `f5e774a0` (inalterada desde a fase 0 do Lab 2.0)                                                          |
| PR #604, #612, #619, #625, #629, #630 | abertos, Draft, sem merge                                                              |
| PR #631           | `lab/parser-lab-1-0` @ `ff4e5593`, Draft, sem merge                                                        |
| PR #632           | `lab/parser-lab-2-0` @ `6d81dd97`, Draft, sem merge                                                        |
| Branch desta missão | `lab/parser-lab-3-0`, criada de `origin/lab/parser-lab-2-0` @ `6d81dd97`                                  |

Como o repositório é público, os runners padrão do GitHub Actions (Linux, Windows, macOS) são
gratuitos. Isso permite a matriz de ambientes da fase 3 sem custo.

## Railway

| Item                                      | Estado                                                                                                     |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Produção (`CS2 Pro Parser Worker`)        | deployment `c372485e` (commit `4f7466e`, 2026-11-25) SUCCESS, o mais recente; não foi tocado               |
| Laboratório (`cs2-pro-parser-lab` / `lab` / `parser-lab`) | deployment ativo `cb2d6be5` (commit `d386888`). Os commits só de docs depois dele foram SKIPPED pelos `watchPatterns` |
| Fatura                                    | uso de US$ 2,33 no período; cobrança de US$ 5,00 (mínimo do plano Hobby)                                   |
| Limite de 128 MiB                         | ativo na página (`CLIENT_DEMO_MAX_BYTES`), no servidor (`_admit_size`, 134.217.729 → 413) e no motor       |

## Motores e artefatos (código)

| Motor       | Versão real                                                                                     | Artefatos                                                                                                                                                                                                                         |
| ----------- | ----------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A (Railway) | `parser-lab:official-clone:f545f1a9808b0a76`                                                    | cópia byte a byte de `services/cs2-demo-parser` do commit implantado `4f7466ec`; `python:3.12-slim@sha256:191083cd…`, CPython 3.12.16, pacotes iguais aos da produção; executado em subprocesso (`parse_demo_file_isolated`) |
| B (navegador) | `browser-official:b251853d7de9edf4` (digest do runner)                                         | Pyodide **314.0.8** (CPython 3.14.2/Emscripten) com o heap limitado por patch pinado; código oficial Python pinado por SHA-256 (10 módulos); WASM do demoparser2 **0.42.2** variante `browser-official` `bf6e0d34…` (3.450.249 B), glue `b3e99c93…` |

Como o WASM foi construído (lido do `artifact-manifest.json` e do código-fonte em
`/tmp/cs2pro-demoparser-0422`):

- `wasm-pack 0.13.1 build --release`, com rustc 1.91.1 e wasm-bindgen 0.2.100;
- `src/wasm/Cargo.toml` traz **`wasm-opt = false`**;
- **sem LTO** e com `codegen-units` padrão (16);
- **sem SIMD**: não há `target-feature`;
- `RUSTFLAGS` contém só o tamanho da pilha e o remapeamento de caminhos.

Por isso, o Binaryen e as flags de compilação ainda não foram explorados. É a linha de pesquisa
"Experimento E".

## O que já foi feito e medido (não repetir sem motivo)

Fontes: `docs/browser-parser/PERFORMANCE_HARDENING_TRACKER.md`,
`H10_MEMORY_CONTROL_AND_EXACT_REFERENCE.md`, `evidence/hardening_round3.json` e os documentos do Lab 2.0.

| Técnica                                                                  | Estado                                                                                                                                    |
| ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Transporte binário GPF1 (TypedArrays), em vez de JSON                    | **implementado**: test60 de 99 s para 54 s; heap JS do Worker de 171 MiB para 22 MiB                                                       |
| Entrada em streaming (janela de 8 MiB; a demo nunca é copiada inteira para o WASM) | **implementado**                                                                                                                 |
| Agrupamento das chamadas de eventos (46 → 1)                             | **implementado**                                                                                                                          |
| Saída em streaming                                                       | **impossível sem alterar o código oficial**, que guarda todas as linhas (comprovado)                                                       |
| Política de instâncias `fresh`/`reuse`/`bounded`                         | **testada**: `bounded` é o padrão; `reuse` foi refutada (+40 a +825 MiB). No Lab 2.0, `reuse` também ficou pior no Edge                     |
| `gc()` forçado depois de cada chamada (só `--expose-gc`)                 | **testado**: −235 MiB (cache112) a −541 MiB (nuke415) no renderer. Indisponível para produtos                                              |
| `gc.collect()` do Python depois de cada chamada                          | **testado no Lab 2.0**: −3,7% de pico em 2 de 3 rodadas, +3% de tempo. Rejeitado                                                           |
| Limite (cap) do heap do Pyodide                                          | **implementado**: falha fechada em vez de crescer sem limite                                                                              |
| Orçamento de memória por chamada                                         | **implementado**                                                                                                                          |
| Sub-worker com COOP/COEP e SharedArrayBuffer                             | **só analisado** no Lab 2.0, sem protótipo                                                                                                 |
| wasm-opt, LTO, `codegen-units = 1`, SIMD                                 | **nunca testados**                                                                                                                        |

## Problemas que continuam abertos

1. **Memória**: o pico é dominado pelos objetos Python do código oficial (522 MiB entre chamadas em
   test60) e pelo heap do Pyodide, que nunca encolhe. Instâncias WASM mortas só são liberadas no
   próximo GC do motor JavaScript.
2. **Chrome no Windows**: degradação progressiva (57 → 384 s) com CPU ~4× mais lenta que o Edge no
   mesmo laço JS, e causa não identificada.
3. **Corpus**: só existem duas demos reais ≤ 128 MiB, test60 (pública) e cache112. As outras locais
   (faceit266, demo2_362, mirage390, nuke415) passam do limite e só servem para análises fora dele,
   sem alegar nada sobre a faixa oficial.
4. **Hardware**: uma única máquina Windows real (20 threads, ~16 GB). Não há máquina de 8 GB,
   macOS nem dispositivo móvel.
5. **Medição da memória total do navegador**: só por `/proc` (Linux headless) ou por capturas do
   Gerenciador de Tarefas.

## Sistemas do laboratório (estado no código)

- Benchmarks: tabela `benchmarks` com `environment_id`, `config_key`, `/summary` e `/compare`;
  regressões acima de +10% ou com veredito ruim.
- Recuperação: só jobs `running` voltam à fila, contados no log de eventos.
- Testes:
  - laboratório: 57 testes Python (`lab/parser-lab/tests`);
  - browser-official: 40 testes vitest;
  - CI `parser-lab.yml`, com 5 jobs.
- Documentação em `docs/parser-lab/`: 1.0, 2.0 e os relatórios por tema.
