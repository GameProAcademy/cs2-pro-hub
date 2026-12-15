> Superado pelo relatório final do PR: `NORMALIZER_1_1_2_RELEASE_READINESS.md` (este fica como histórico da revisão 1.1.1).

# Universal Demo Normalizer 1.1.1 — Revisão: varredura zstd cancelável e limites de recursos

Data: 2026-12-15 (America/Sao_Paulo). Branch `hardening/normalizer-1-1-1`, base `main` `3424de4fc4eb` (1.1 = #644 `ea1d1caf`, publicado `75ee3219`).
Escopo: só `src/lib/importer/zstdDecode.ts`, os testes, as fixtures SIMULATED, o harness do navegador e este documento. Inalterados: Server Parser 2.0, extensão, Browser Parser/shadow, migrações, Railway, #644 e a documentação 1.1.

## 1. Varredura zstd

### Problema (1.1, provado)

`scanZstdFrames()` era um laço síncrono sem `AbortSignal`, chamado antes de qualquer decode.

- Medido em Node: 9,1–9,6 ns por cabeçalho de bloco (4 M blocos vazios = 12 MB em 36–38 ms).
- Extrapolação, não medida: entrada de 1,5 GB só com blocos de 3 bytes ≈ 500 M blocos ≈ 4,8 s sem ponto de cancelamento.
- A lista de frames não tinha limite: milhões de frames minúsculos = milhões de objetos.

### Correção

- O walker virou um gerador que pausa a cada `SCAN_PAUSE_BLOCKS` = 16.384 blocos.
- `scanZstdFramesAsync`, usado por `decodeZstd`, cede uma fronteira de tarefa (`yieldTask`) e verifica o sinal a cada pausa.
- O decode só começa se a varredura terminou e o sinal não foi abortado.
- `MAX_ZSTD_FRAMES` = 65.536 → `ZSTD_TOO_MANY_FRAMES`.
- `scanZstdFrames` síncrono continua igual: as regras do RFC 8878 estão num único walker.

### Evidência

| Prova                                                                         | Resultado                                                                                                                                     |
| ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Node: cancelamento na 3ª pausa de ~244 (4 M blocos)                           | `DECODE_CANCELLED`, 3 pausas, 0 progresso, **0 decoders `fzstd` criados**                                                                     |
| Node: `normalizeDemo` timeout 1 ms durante a varredura                        | `NORMALIZE_TIMEOUT`; 1 s depois, 0 decoders criados                                                                                           |
| Node: event loop durante a varredura                                          | > 200 pausas, timers rodando                                                                                                                  |
| Node: varredura async = síncrona                                              | igual para 5 fixtures (com/sem checksum, multiframe, parcial, skippable)                                                                      |
| Chromium 158 real, Worker: 1 bloco raw de 96 KiB + 16 M blocos vazios (48 MB) | controle 3.078 ms / 3.300 ms CPU; após cancelar aos 150 ms: 40 ms de CPU do Chrome em 1,5 s, Worker fechado 3 ms depois; timeout: 30 ms, 2 ms |
| Custo                                                                         | varredura via gerador: 13,8 ns por bloco contra 9,6 na 1.1 (+44 %, ≈ 55 ms para 4 M blocos)                                                   |

A prova determinística de que o cancelamento cai **dentro** da varredura é a de Node (contagem de pausas e decoders). No Chromium, a prova é que o Worker para; a hipótese de que 150 ms caem na varredura vem do custo medido por bloco.

## 2. Limite de expansão zstd

### Problema (1.1, provado com contador no `fzstd` real)

O callback do `Decompress` só descartava a saída depois do `overflow`. O `push` de uma fatia de 1 MiB de entrada continuava até o fim.

| Bomba                                              | Entrada | Teto    | Bytes gerados pelo decoder na 1.1 | Excedente | Tempo               |
| -------------------------------------------------- | ------- | ------- | --------------------------------- | --------- | ------------------- |
| RLE 2.000 × 128 KiB                                | 8 kB    | 128 kB  | 262.144.000                       | 262 MB    | 0,22 s              |
| RLE 20.000 × 128 KiB                               | 80 kB   | 1,28 MB | 2.621.440.000                     | 2,62 GB   | 1,65–1,72 s         |
| Blocos comprimidos, 256 MiB, sem tamanho declarado | 350 kB  | 5,6 MB  | 268.435.208                       | 263 MB    | 2,87 s (3,28 s CPU) |

Extrapolação, não medida: 1 MiB de entrada RLE = 262.144 blocos ≈ 34 GB de saída gerada e descartada por fatia.

Memória na mesma medição: a 1.1 copiava cada bloco emitido para um array próprio. 1 bloco de 96 KiB + 4 M blocos vazios → **4.000.002 arrays, 789 MB de heap retido** para 96 KiB de saída.

### Correção

1. **Antes de decodificar:** recusa (`OUTPUT_TOO_LARGE` → `EXPANSION_RATIO_EXCEEDED`) quando a soma dos `Frame_Content_Size` declarados, ou a saída exata dos blocos raw + RLE (conhecida pelo cabeçalho), passa do teto.
2. **Durante o decode:** a entrada é empurrada em pedaços que terminam em fronteira de bloco e cuja saída máxima possível é ≤ `PIECE_OUTPUT_BUDGET` (4 MiB) + 1 bloco (bloco comprimido ≤ 128 KiB), ou ≥ 1 MiB de entrada. O `overflow` é checado após cada pedaço. Antes de cada pedaço há uma pré-checagem pela parte exata.
3. **Memória:** a saída é copiada para buffers de 1 MiB (`ChunkSink`). O número de arrays é ~saída/1 MiB, qualquer que seja a estrutura de blocos.
4. Checksum XXH64 e `Frame_Content_Size` continuam verificados no fim de cada frame. O hash é atualizado com cada bloco emitido, antes da cópia.

### Evidência (mesmo contador, depois)

| Bomba                                            | Bytes gerados pelo decoder    | Excedente                     | Tempo                  |
| ------------------------------------------------ | ----------------------------- | ----------------------------- | ---------------------- |
| RLE 2.000 / 20.000 blocos                        | 0 (recusada pelos cabeçalhos) | —                             | 0 / 15 ms              |
| Blocos comprimidos 256 MiB sem tamanho declarado | 5.816.320                     | 224.064 B (≤ 4 MiB + 128 KiB) | 224 ms (259 ms CPU)    |
| 4 M blocos vazios + 96 KiB                       | 1 array, 9 MB de heap         | —                             | 773 ms (1.1: 2.158 ms) |

Testes permanentes em `normalizerResourceLimits.test.ts` (10), com contador no `fzstd`:

- bomba RLE: 0 bytes;
- bomba com tamanho declarado (fixture `zst_compressed_bomb_fcs`): 0 bytes;
- bomba de blocos comprimidos sem tamanho (fixture `zst_compressed_bomb_no_fcs`, 64 MiB): excedente ≤ 4 MiB + 128 KiB e total < 16 MiB;
- 2 M blocos vazios: 1 array;
- demos válidas com checksum seguem passando, e checksum errado segue `CHECKSUM_MISMATCH`.

## 3. Regressão

| Suite                                           | Resultado                                                                                                            |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `normalizeDemo.test.ts`                         | 56/56 (54 + 2 fixtures novas de bomba)                                                                               |
| `xxh64.test.ts`                                 | 22/22 (vetores inalterados)                                                                                          |
| `normalizerCancellation.test.ts`                | 15/15; expectativa de fatias ajustada para pedaços alinhados a bloco (16–17 em 16 MiB, antes exatamente 17)          |
| `normalizerResourceLimits.test.ts` (novo)       | 10/10, 3 execuções seguidas                                                                                          |
| importer + steam + integrations + hybrid-parser | 422/422                                                                                                              |
| Chromium 158 real (`results.json`)              | 48/48 casos (eram 43 + 2 fixtures + 3 da sonda de varredura); 6/6 veredictos de cancelamento; Workers 32/32 fechados |
| `vitest run` completo                           | 4.712 ok; 1 falha do ambiente local (`uploadLifecycleConcurrency`: `initdb` ausente, exit 127; passa no CI)          |
| `tsc`, `eslint`                                 | 0 erros (125 avisos preexistentes)                                                                                   |

## 4. Matriz

| Item                                                            | Estado                 | Evidência                                                      |
| --------------------------------------------------------------- | ---------------------- | -------------------------------------------------------------- |
| Varredura cooperativa + AbortSignal + fronteiras de tarefa      | PASS                   | Node e Chromium acima                                          |
| Decode não começa após varredura cancelada                      | PASS                   | 0 decoders criados                                             |
| RFC 8878 preservado (concatenados, skippable, blocos, checksum) | PASS                   | async = sync; 56 casos do normalizador                         |
| Limite de saída: excedente máximo                               | PASS                   | ≤ 4 MiB + 128 KiB (medido 224 kB); antes, sem limite (2,62 GB) |
| CPU da bomba                                                    | PASS                   | 3,28 s → 0,26 s (256 MiB); RLE 1,7 s → 0                       |
| Memória (objetos/heap)                                          | PASS                   | 4 M arrays / 789 MB → 1 array / 9 MB                           |
| Integridade checksum e tamanho declarado                        | PASS                   | `CHECKSUM_MISMATCH`, `CONTENT_SIZE_MISMATCH` inalterados       |
| CI / F553 / Main required gates                                 | ver PR                 | —                                                              |
| Publicação                                                      | NÃO FEITA (por design) | produção segue na 1.1 (`75ee3219`) até a revisão               |
| Edge/Chrome físicos, Firefox, Safari                            | NOT TESTED             | —                                                              |
| Demos FACEIT reais                                              | NOT TESTED             | nenhuma disponível                                             |
