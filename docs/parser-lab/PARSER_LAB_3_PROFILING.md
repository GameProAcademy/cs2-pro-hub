# CS2 PRO PARSER LAB 3.0 — fase 2: profiling por etapa do motor B

Ambiente das medições (identificado e nunca misturado com outros):

- **L2**: contêiner Linux do agente, 2 vCPU e 7,8 GiB, Chrome for Testing 158 headless e Node 22.
- Pyodide 314.0.8 e WASM `bf6e0d34…`.
- Demos reais: test60 (60.601.900 B, `84a1a419…`, pública) e cache112 (112.183.291 B, `985f5b78…`).
- Política `bounded`, transporte binário GPF1, entrada em streaming.

Fontes de cada número:

| Fonte                                               | O que mede                                                                                                                         |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `chrome-driver.mjs`                                 | tempo de cada etapa do Worker (`STAGE`); RSS por processo do Chrome em `/proc`, a cada 100 ms; heap JS por CDP                     |
| registro de chamadas do bridge (`BridgeCallRecord`) | duração de cada chamada WASM, bytes lidos da demo, bytes devolvidos ao Python, memória da instância, heap do Python antes e depois |
| `node-host.ts` com `CPROFILE=1`                     | cProfile do CPython dentro do Pyodide (Node). **Infla o tempo ~3×**; só as proporções valem                                        |
| referência CPython 3.12.16 (`cpython_reference.py`) | o mesmo código oficial nativo, para comparação                                                                                     |

Reproduzir:

```
# bundle e servidor
NODE_ENV=development VITE_BROWSER_OFFICIAL_PARSER=lab PYODIDE_DIR=… WHEELS_DIR=… npx vite build --config scripts/browser-official/lab/vite.official.lab.config.mjs
node scripts/browser-official/lab/serve.mjs /tmp/official-lab 4180 &
# uma execução no Chrome headless
PLAYWRIGHT_CORE=… OUT_DIR=/tmp/l3/base node scripts/browser-official/lab/chrome-driver.mjs <demo> <rótulo> http://127.0.0.1:4180 0
# cProfile
DEMO=<demo> OUT=… PYODIDE_DIR=… WHEELS_DIR=… CPROFILE=1 CPROFILE_OUT=… npx vitest run --config scripts/browser-official/lab/vitest.lab.config.ts run-node
```

## 1. Linha do tempo (Chrome headless, L2; execução fria, perfil novo)

| Etapa                                                                   | test60                          | cache112                        |
| ----------------------------------------------------------------------- | ------------------------------- | ------------------------------- |
| leitura e SHA-256 do arquivo (`HASH`)                                   | 1,3 s                           | 2,2 s                           |
| download e verificação dos assets                                       | 0,2 s                           | 0,2 s                           |
| inicialização do Pyodide                                                | 2,4 s                           | 2,3 s                           |
| pacotes (numpy, pandas, …)                                              | 3,9 s                           | 3,6 s                           |
| compilação do WASM do demoparser2                                       | 0,05 s                          | 0,04 s                          |
| **RUN** (código oficial + chamadas WASM)                                | **40,6 s**                      | **44,5 s**                      |
| ↳ chamadas WASM (parsing binário, eventos, entidades, ticks)            | **13,7 s (34%)** em 14 chamadas | **23,0 s (52%)** em 11 chamadas |
| ↳ Python oficial (frames → registros, RAW, HOT) e decodificação no shim | **26,9 s (66%)**                | **21,4 s (48%)**                |
| evidência RAW (`evidence:end − parse:end`)                              | 0,5 s                           | 0,5 s                           |
| HOT (`hot:end − evidence:end`)                                          | 0,15 s                          | 0,18 s                          |
| serialização da saída (`output`)                                        | ~0,5 s                          | ~0,6 s                          |
| **total no Worker**                                                     | **47,2 s** (2ª rodada: 50,8 s)  | **50,5 s**                      |

O CANONICAL e as métricas não rodam no Worker: são a cadeia de contrato do comparador do
laboratório (servidor). A comparação leva menos de 1 s por execução no Railway.

## 2. Chamadas WASM (a demo é percorrida inteira em cada uma)

| #     | Chamada (cache112)             | ms    | saída para o Python | instância WASM |
| ----- | ------------------------------ | ----- | ------------------- | -------------- |
| 1     | `parseHeader`                  | 31    | 0                   | 18 MiB         |
| 2     | `listUpdatedFieldsNormal`      | 4.060 | 0 (JSON pequeno)    | 44 MiB         |
| 3     | `listGameEventsNormal`         | 743   | 0                   | 44 MiB         |
| 4     | `parseEventFrames` (lote)      | 2.593 | 0,7 MiB             | 49 MiB         |
| 5     | `parseEventFrame` player_death | 2.285 | ~0                  | 49 MiB         |
| 6     | `parseEventFrame` round_end    | 2.396 | ~0                  | 49 MiB         |
| 7     | `parsePlayerInfoFrame`         | 762   | ~0                  | 49 MiB         |
| 8     | `parseTicksFrame`              | 2.828 | 19,4 MiB            | 105 MiB        |
| 9     | `parseGrenadesFrame`           | 2.855 | 41,3 MiB            | 232 MiB        |
| 10–11 | `parseTicksFrame` (×2)         | 4.494 | ~0                  | 232 MiB        |

Bytes lidos da demo, somando todas as chamadas: test60 1.560 MiB (26× o arquivo); cache112
2.219 MiB (20× o arquivo). Cada leitura é uma cópia de 8 MiB, do `File` para a memória da
instância (`FileReaderSync`). A demo nunca fica inteira na memória.

Cópias estimadas por frame devolvido: memória do WASM → `Uint8Array` do JS (1) → heap do Pyodide
(1) → colunas numpy/pandas (1). Antes do GPF1 eram 3–4 cópias a mais
(`PERFORMANCE_HARDENING_TRACKER.md`).

## 3. Onde vai o tempo do Python (cProfile, test60; proporções)

| Função (arquivo oficial, não alterável)                                | tempo cumulativo | parcela do total |
| ---------------------------------------------------------------------- | ---------------- | ---------------- |
| `parser.build_raw_evidence`                                            | 68,7 s           | 49%              |
| ↳ `raw_evidence.field_coverage` (3 chamadas, 5 M `_int`, 4,5 M `_num`) | 54,7 s           | 39%              |
| `parser._parse_round_state_transitions` (`df.loc` por linha)           | 30,8 s           | 22%              |
| `pandas.DataFrame.to_dict` (54 chamadas)                               | 11,9 s           | 9%               |
| shim: decodificação GPF1 → pandas (`_series_bin`)                      | 4,5 s            | 3%               |
| chamadas ao WASM (`_call_binary`, o tempo do JS/WASM aparece aqui)     | 10,9 s           | 8%               |
| `json` (serialização em Python puro)                                   | 3,0 s            | 2%               |

O total do cProfile é 136 s (contra 40,6 s sem o profiler), porque o profiler encarece cada chamada
Python. Sem ele, o tempo do Python oficial é ~27 s em test60 (seção 1).

**Comparação com o CPython nativo** (mesmo contêiner L2, referência exata 3.12.16 com o binding
nativo do demoparser2): test60 levou **65,7 s** de parede (`cpython_reference.py`, inclui gravar o
JSON completo). No Railway (2 vCPU), o motor A leva 37–43 s. Conclusão comprovada: o Pyodide
**não** é o gargalo principal. O código oficial é caro nos dois ambientes, e o motor B fica na
mesma ordem de grandeza do motor A.

## 4. Memória por etapa (test60, Chrome headless L2)

| Momento                                        | heap do Python | maior instância WASM | renderer (pico) | Chrome total (pico)                    |
| ---------------------------------------------- | -------------- | -------------------- | --------------- | -------------------------------------- |
| início do RUN                                  | 75 MiB         | —                    |                 |                                        |
| depois dos ticks e das granadas (chamadas 8–9) | 224–269 MiB    | 136–202 MiB          |                 |                                        |
| fim do parse (`parse:end`)                     | 702–737 MiB    | 202 MiB              |                 |                                        |
| execução inteira                               |                |                      | 1.698–1.705 MiB | 2.316–2.346 MiB                        |
| 10 s depois do fim (Worker encerrado, GC)      |                |                      |                 | 844 MiB (o Chrome com a página aberta) |

cache112: heap do Python de 322 MiB na última chamada e 762 MiB no fim; instância de 232 MiB;
renderer de 1.669 MiB; total de 2.291 MiB.

O pico de memória acontece **depois** da última chamada WASM, no código oficial que monta
registros e evidência. Isso confirma a limitação já documentada: nenhum ajuste no bridge reduz esse
pico sem mudar o código oficial.

## 5. O que o profiling decidiu

1. O teto de ganho com qualquer otimização de WASM (wasm-opt, LTO, SIMD, threads) é **34% em
   test60 e 52% em cache112**, e só se o WASM ficasse instantâneo. Nos experimentos, o ganho real
   ficou em ≤9% da parcela WASM (`PARSER_LAB_3_OPTIMIZATION_REPORT.md`).
2. A maior parcela é o código Python oficial, que é intocável. O GC do CPython foi testado porque o
   perfil mostra alocação massiva de objetos: sem ganho significativo.
3. A demo é percorrida 11–14 vezes. Juntar passadas (eventos e ticks) é a maior alavanca restante
   do lado WASM: até ~10% em cache112 (chamadas 5 e 6). Exige um export Rust de múltiplas consultas
   e prova de equivalência. Fica documentada, sem protótipo (ver otimização B2).
