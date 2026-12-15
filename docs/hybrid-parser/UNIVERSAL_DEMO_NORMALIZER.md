# Universal Demo Normalizer 1.0

Arquivo: `src/lib/importer/normalizeDemo.ts` (`NORMALIZER_VERSION = "1.0.0"`). Testes: `src/lib/importer/__tests__/normalizeDemo.test.ts`.

## Detecção (só por bytes)

| Assinatura                       | Formato        | Origem                            | Decodificador reutilizado                                      |
| -------------------------------- | -------------- | --------------------------------- | -------------------------------------------------------------- |
| `PBDEMS2\0`                      | dem            | Gamers Club / arquivo direto      | —                                                              |
| `BZh`                            | bzip2          | Steam `.dem.bz2`                  | `steam/autoimport/bunzip2.ts` (via `decompressReplay`, Worker) |
| `28 B5 2F FD`                    | zstd           | FACEIT `.dem.zst`                 | `fzstd` via `unzstd` (`demoFile.ts`)                           |
| `1F 8B`                          | gzip           | `.dem.gz`                         | `DecompressionStream` via `gunzip` (`demoFile.ts`)             |
| `PK..`, `Rar!`, `7z..`           | zip / rar / 7z | —                                 | **recusado**: `UNSUPPORTED_ARCHIVE`                            |
| `<`, `{`, `[` (após BOM/espaços) | html           | página de login, 404, erro S3/CDN | **recusado**: `HTML_RESPONSE`                                  |

Nenhum decodificador novo foi escrito. `prepareDemoBytes` virou um wrapper do normalizador (códigos antigos preservados para as UIs) e `acquireSteamDemos` passou a usá-lo no lugar da checagem só de cabeçalho.

## Limites

| Limite                    | Valor                          | Evidência                                                                                                  |
| ------------------------- | ------------------------------ | ---------------------------------------------------------------------------------------------------------- |
| Saída máxima              | `MAX_DEMO_SIZE_BYTES` (1,5 GB) | `src/config/pipeline.ts`, igual ao servidor                                                                |
| Saída mínima              | `MIN_DEMO_SIZE_BYTES` (64 KB)  | igual ao `validateDemoFile` do servidor                                                                    |
| Entrada comprimida máxima | 1,5 GB                         | demos quase não comprimem (abaixo)                                                                         |
| Razão de expansão         | 16×                            | medido na demo pública test60 (60.601.900 B): bzip2 -9 1,29×; zstd -3 1,25×; zstd -19 1,44×; gzip -9 1,24× |
| Tempo                     | 180 s                          | `NORMALIZE_TIMEOUT_MS`; `AbortSignal` para cancelar                                                        |

O limite efetivo passado a cada decodificador é `min(1,5 GB, comprimido × 16)`. A bomba é parada **durante** a decodificação (teste: o bzip2 injetado recebe exatamente `len × 16`).

## Validação do resultado

- `PBDEMS2\0` no início;
- tamanho ≥ 64 KB;
- os offsets do trailer (int32 LE em 8 e 12) não podem passar do fim: download truncado é `TRUNCATED_DEMO`. Verificado em demos reais: test60 `60601882/60601877 < 60601900`; cache112 `112183273/112180987 < 112183291`; uma cópia truncada de cache112 (20 MB) tem offsets além do fim. Offsets 0 (demo sem trailer) são aceitos com `trailerPresent: false`;
- SHA-256 incremental (`Sha256` de `pipeline/sha256.ts`). É só chave de idempotência; a integridade continua sendo provada no servidor.

## Saída e erros

`{ chunks, sourceFormat, compressedBytes, normalizedBytes, sha256, normalizerVersion, durationMs, validation }`.
Erros: `NormalizeError { code, stage, format, detail? }`, mensagem = código, nunca o conteúdo. Códigos: `EMPTY_FILE, UNSUPPORTED_ARCHIVE, HTML_RESPONSE, NOT_A_CS2_DEMO, INPUT_TOO_LARGE, OUTPUT_TOO_LARGE, EXPANSION_RATIO_EXCEEDED, DEMO_TOO_SMALL, TRUNCATED_DEMO, CRC_MISMATCH, DECOMPRESSION_FAILED, NORMALIZE_TIMEOUT, NORMALIZE_CANCELLED`.

## Lacuna PROVADA

`fzstd 0.1.1` pula o checksum opcional do zstd (`lib/index.js`, `bt = st.b + (st.c * 4)`). Um bit invertido num bloco literal decodifica para outro payload com cara de demo, com SHA diferente. O normalizador não detecta isso (teste `PROVEN GAP`). Impacto: o servidor recebe bytes errados e falha ou produz outro resultado. Como o servidor é a autoridade e o navegador não publica, o risco fica num job com falha. Correção possível: verificar XXH64 quando a flag de checksum do frame estiver ligada (não feito).
