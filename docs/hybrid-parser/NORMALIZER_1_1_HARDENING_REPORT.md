# Universal Demo Normalizer 1.1 — Hardening

Data: 2026-12-15 (America/Sao_Paulo). Branch `hardening/normalizer-1-1`, base `main` `e59244137b85`.
Escopo: só o normalizador do cliente. Fora do escopo e **inalterados**: Server Parser 2.0, extensão, Browser Parser, shadow (desligado), migrações, Railway, regra do CANONICAL.

## 1. Zstandard — checksum

### Fatos provados

| Fato                                                               | Evidência                                                                                                                                                                                                     |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `fzstd 0.1.1` não verifica o checksum                              | `node_modules/fzstd/lib/index.js`: após o último bloco faz `this.s = this.s.c * 4` e pula 4 bytes                                                                                                             |
| XXH64 próprio confere com a referência                             | `xxh64.test.ts`: 22 vetores (0–100.003 bytes) do Python `xxhash` 4.1.0, cada um também em 5 fatiamentos; demo pública test60 (60.601.900 B): `4348adb0948878e8` = Python, ~1,5 s em Node                      |
| Checksum correto aceito                                            | `faceit_zst_checksum`, `_checksum_multiframe`, `_no_content_size`, `_skippable_prefix` → `CHECKSUM_VERIFIED`, mesmo SHA-256                                                                                   |
| Checksum incorreto recusado                                        | `zst_checksum_wrong` (só o checksum alterado) → `CHECKSUM_MISMATCH`                                                                                                                                           |
| Payload corrompido com checksum recusado                           | `zst_checksum_payload_corrupt` → `CHECKSUM_MISMATCH`                                                                                                                                                          |
| Checksum ausente                                                   | `faceit_zst`, `_multiframe` → aceito, `containerIntegrity: "UNVERIFIED"`; payload corrompido sem checksum → aceito **sinalizado** `UNVERIFIED`                                                                |
| Misto (1 frame com, 1 sem)                                         | `faceit_zst_partial_checksum` → `PARTIALLY_VERIFIED`                                                                                                                                                          |
| Blocos raw, RLE e comprimidos no mesmo frame                       | fixture `mixed.zst_checksum`: o frame walker conta >0 de cada tipo; SHA = `mixed_sha256`; `CHECKSUM_VERIFIED`                                                                                                 |
| Concatenados / skippable / lixo final / bloco reservado / truncado | multiframe OK; frame skippable antes (pzstd) OK; `zst_trailing_garbage` → `DECOMPRESSION_FAILED`; `zst_reserved_block` → `DECOMPRESSION_FAILED`; `zst_checksum_truncated`, `zst_truncated` → `TRUNCATED_DEMO` |

### Hipótese / falta evidência

- **Não sei se os `.dem.zst` reais da FACEIT trazem checksum.** Nenhuma demo FACEIT real foi usada (nenhuma disponível; demos privadas não vão para o CI). Se não trouxerem, elas passam como `UNVERIFIED`, igual ao comportamento da 1.0, mas agora explícito.
- O app ainda não exibe `containerIntegrity`. Por ora é só um campo do resultado; o servidor segue sendo a autoridade de integridade.

## 2. Cancelamento real

### Problemas da 1.0 (código)

| Problema                                                        | Onde (1.0)                                           |
| --------------------------------------------------------------- | ---------------------------------------------------- |
| `Promise.race` só rejeitava; o decoder continuava               | `normalizeDemo.ts`, guard de timeout/abort           |
| Worker bzip2 não era terminado no timeout/cancelamento          | `decompress.ts` só chamava `terminate()` ao terminar |
| Stream gzip seguia ativo após estouro de limite ou cancelamento | `demoFile.ts` `gunzip`: sem `reader.cancel()`        |
| zstd síncrono na thread principal                               | `demoFile.ts` `unzstd`                               |

### Correções (1.1)

- `normalizeDemo` cria um `AbortController` interno. Cancelamento externo ou timeout abortam o **decoder**, e o sinal é repassado a todos.
- `workerRun.ts`: um Worker por decode, `terminate()` no abort ou timeout, e resposta tardia ignorada. Fallback local só quando o Worker não consegue iniciar.
- zstd: Worker `zstd.worker.ts`. O fallback local é cooperativo (fatias de 1 MiB, cede o event loop, para na fatia seguinte).
- gzip: `reader.cancel()` no abort, no estouro de limite e em erro.
- bzip2: Worker terminado; o fallback para no bloco seguinte.
- **Achado no navegador real:** no Chromium 158, `terminate()` num Worker preso numa única tarefa síncrona longa **não** o parou. A CPU continuou ocupada até o fim natural do decode, com o evento `close` 1,7–1,9 s depois. Os Workers agora cedem uma fronteira de tarefa (`yieldTask.ts`, MessageChannel, sem o atraso de 4 ms do `setTimeout`) entre fatias/blocos.

### Evidência (Node, `normalizerCancellation.test.ts`, 15 testes, 3 execuções seguidas sem falha)

- zstd local: abort após a 1ª de 17 fatias → só 1 fatia decodificada, zero progresso depois;
- timeout do `normalizeDemo` → sem progresso após a rejeição;
- timers rodam durante o decode (event loop livre);
- Worker zstd (falso): `terminate()` 1×, `onmessage` nulo, resposta tardia sem efeito;
- Worker bzip2 terminado no cancelamento; fallback bzip2 para após o 1º bloco;
- gzip: 1 leitura e nenhuma após o abort; estouro de limite também cancela o leitor;
- listeners do sinal do chamador: adicionados = removidos (dem, bz2, zst, gz).

### Evidência (Chromium 158 real, headless) — `scripts/hybrid-parser/normalizer-browser/results.json`

Harness: `page.ts` + `run.mjs`. Ele empacota os módulos do produto sem mudanças (Workers reais, `DecompressionStream` real) e mede a CPU de todos os processos do Chrome via `/proc` e o evento `close` dos Workers.

| Decode longo                              | Controle (até o fim)   | CPU do Chrome em 1,5 s após cancelar | após timeout | Worker fechado após a rejeição |
| ----------------------------------------- | ---------------------- | ------------------------------------ | ------------ | ------------------------------ |
| zstd 64 MiB com checksum                  | 1.933 ms, 2.050 ms CPU | 70 ms                                | 60 ms        | 10 ms / ≤0 ms                  |
| bzip2 48 MiB                              | 4.064 ms, 4.400 ms CPU | 140 ms                               | 130 ms       | 87 ms / 57 ms                  |
| zstd antes do `yieldTask` (mesmo harness) | 1.953 ms, 2.070 ms CPU | **1.580 ms**                         | **1.690 ms** | ~1,8 s (fim natural)           |

"≤0 ms" significa que o `close` chegou antes da marca de rejeição. Cada Worker criado foi fechado (27/27). gzip real: 3 leituras e 0 após o abort. Ceder entre fatias não deixou o decode completo mais lento (1.933 ms contra 1.953 ms).

## 3. Testes

| Suite                                                           | Resultado                                                                                                   |
| --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `normalizeDemo.test.ts` (eram 33)                               | 54/54                                                                                                       |
| `xxh64.test.ts`                                                 | 22/22                                                                                                       |
| `normalizerCancellation.test.ts`                                | 15/15                                                                                                       |
| importer + steam + integrations + hybrid-parser (eram 329 + 24) | 411/411                                                                                                     |
| Navegador real (Chromium 158)                                   | 43/43 casos + 4/4 veredictos de cancelamento                                                                |
| `vitest run` completo                                           | 4.700 ok; 1 falha local do ambiente (`uploadLifecycleConcurrency`: `initdb` ausente, exit 127; passa no CI) |
| `tsc --noEmit`, `eslint .`                                      | 0 erros                                                                                                     |

Fixtures: SIMULATED, deterministas (`make_simulated_containers.py` regenerado 2× = `diff` vazio). Nenhuma demo privada. A demo pública test60 foi usada só localmente, para a velocidade do XXH64.

## 4. Matriz

| Item                                      | Estado            | Motivo                                                                                                                                                                                                                                                                                                                                                          |
| ----------------------------------------- | ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.dem`                                    | PASS              | Node + Chromium                                                                                                                                                                                                                                                                                                                                                 |
| `.dem.bz2`                                | PASS              | idem, CRC                                                                                                                                                                                                                                                                                                                                                       |
| `.dem.zst` com checksum                   | PASS              | idem                                                                                                                                                                                                                                                                                                                                                            |
| `.dem.zst` sem checksum                   | PARTIAL           | aceito e sinalizado `UNVERIFIED`; integridade não provável pelo contêiner                                                                                                                                                                                                                                                                                       |
| `.dem.gz`                                 | PASS              | trailer verificado pela plataforma; `gz_corrupt` recusado                                                                                                                                                                                                                                                                                                       |
| Truncados                                 | PASS              | bz2, zst (walker), gz, dem (offsets)                                                                                                                                                                                                                                                                                                                            |
| Contêineres corrompidos                   | PASS              | bz2 CRC, zst checksum/bloco reservado/lixo, gz                                                                                                                                                                                                                                                                                                                  |
| Bombas                                    | PASS              | bz2, zst, gz → `EXPANSION_RATIO_EXCEEDED`                                                                                                                                                                                                                                                                                                                       |
| Timeout                                   | PASS              | Node + Chromium (Worker fecha, CPU para)                                                                                                                                                                                                                                                                                                                        |
| Cancelamento                              | PASS              | idem                                                                                                                                                                                                                                                                                                                                                            |
| Liberação de recursos                     | PASS              | Workers 27/27 fechados, leitor gzip cancelado, listeners removidos                                                                                                                                                                                                                                                                                              |
| Demos FACEIT/GC/Steam reais pela extensão | NOT TESTED        | sem demo disponível; não usar privadas                                                                                                                                                                                                                                                                                                                          |
| Edge e Chrome físicos                     | NOT TESTED        | só Chromium headless 158 nesta missão                                                                                                                                                                                                                                                                                                                           |
| Firefox / Safari                          | NOT TESTED        | —                                                                                                                                                                                                                                                                                                                                                               |
| CI / F553                                 | PASS              | #644 head `95bfe94a`: Web tests/lint/build, CS2 parser tests, Contract-sensitive parser tests, F553 R11.2 EXECUTION, Main required gates — success (run 49463533965); build emite `zstd.worker-BLaLbNUq.js`                                                                                                                                                     |
| Merge                                     | PASS              | #644 → `main` `ea1d1cafc02f`                                                                                                                                                                                                                                                                                                                                    |
| Lovable                                   | PASS              | sincronizado (`latest_commit_sha` = `ea1d1caf`). A publicação `a79a22a2` nunca chegou a servir; a `75ee3219` serve em gameprohub.lovable.app e em gamepro.network (`x-deployment-id`), com o mesmo `zstd.worker-BLaLbNUq.js` do CI                                                                                                                              |
| Produção (decoders)                       | PASS              | em gamepro.network, os Workers publicados com as fixtures SIMULATED do commit `ea1d1caf`: zstd com checksum → `CHECKSUM_VERIFIED` + SHA igual; sem checksum → `UNVERIFIED` + SHA igual; checksum errado e payload corrompido → `ZSTD_CHECKSUM_MISMATCH`; truncado → `UNEXPECTED_INPUT_EOF`; bzip2 OK/`CRC_MISMATCH`/`UNEXPECTED_INPUT_EOF`, progresso em fração |
| Fluxo de importação completo em produção  | NOT TESTED        | sem demo real disponível na conta; só os decoders publicados foram exercitados                                                                                                                                                                                                                                                                                  |
| Railway                                   | PASS (inalterado) | deploy ativo segue `5808f41e` (#636); nenhum deploy novo                                                                                                                                                                                                                                                                                                        |
