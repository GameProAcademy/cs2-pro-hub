# Universal Demo Normalizer 1.1.2 — Release readiness (PR #646)

Data: 2026-12-15 (America/Sao_Paulo). Branch `hardening/normalizer-1-1-1`. Base `main` `3424de4fc4eb`.
**Este documento não autoriza merge nem publicação.** A produção segue na 1.1.

## 0. Estado inicial auditado (antes de qualquer alteração)

| Item                            | Valor                                                                                                                                     | Fonte                         |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- |
| `main`                          | `3424de4fc4eb211800287136044bcb5a49ee2f30`                                                                                                | `git fetch`                   |
| PR #646                         | aberto, não draft, não mesclado, head `c3901bf3e015`, `mergeable_state: clean`                                                            | API do GitHub                 |
| Commits desde a auditoria 1.1.1 | nenhum além de `c85975e5`, `c3901bf3`                                                                                                     | `git log origin/main..branch` |
| Checks em `c3901bf3`            | Web tests/lint/build, CS2 parser tests, Contract-sensitive parser tests, F553 R11.2, Main required gates: todos success (run 49477496439) | API de check-runs             |
| Lovable                         | `latest_commit_sha` = `3424de4f` (main, só docs depois do código 1.1)                                                                     | `get_project`                 |
| Publicado em gamepro.network    | `x-deployment-id` = `75ee3219…`, bundle sem `ZSTD_TOO_MANY_FRAMES` (código 1.1)                                                           | fetch no próprio domínio      |

## 1. O que mudou nesta etapa

### 1.1 Versionamento

- `NORMALIZER_VERSION` era `"1.1.0"` no código 1.1.1 (achado da auditoria).
- Agora é `"1.1.2"`: esta etapa trouxe mudanças funcionais além da 1.1.1 (itens 1.2, 1.3 e 1.4).
- Histórico ao lado da constante: 1.0.0 = #642; 1.1.0 = #644 (publicado); 1.1.1 = estado de revisão deste PR, nunca publicado; 1.1.2 = código final deste PR.
- Pontos de uso: `normalizerVersion` existe só no resultado de `normalizeDemo()`. Não é persistido, exibido nem enviado, e não há migration (`grep` em `src`, `scripts`, `supabase`, `services`).
- Testes: o resultado informa a constante; um teste fixa a constante em `"1.1.2"`. Os harnesses físico e de demos reais conferem `version === "1.1.2"` em cada caso.

### 1.2 Tratamento de erros

`toDemoFileError` mapeia para 5 categorias; `demoErrorCategory` dá a categoria e `m3.demoerr.*` a mensagem, nos 5 idiomas.

| Código do decoder                                                                                                                 | Código do normalizer                                                                     | Código do adapter                                       | Categoria / mensagem |
| --------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------- | -------------------- |
| `ZSTD_TOO_MANY_FRAMES`, `ZSTD_WINDOW_TOO_LARGE`, `ZSTD_DECODE_WORK_EXCEEDED`                                                      | `ZSTD_LIMIT_EXCEEDED`                                                                    | `LIMIT_EXCEEDED`                                        | limite de segurança  |
| `OUTPUT_TOO_LARGE` (e razão, entrada)                                                                                             | `EXPANSION_RATIO_EXCEEDED` / `OUTPUT_TOO_LARGE` / `INPUT_TOO_LARGE`                      | `OUTPUT_TOO_LARGE`                                      | limite de segurança  |
| `ZSTD_CHECKSUM_MISMATCH`                                                                                                          | `CHECKSUM_MISMATCH`                                                                      | `DEMO_CORRUPTED`                                        | corrompido           |
| `ZSTD_CONTENT_SIZE_MISMATCH`                                                                                                      | `CONTENT_SIZE_MISMATCH`                                                                  | `DEMO_CORRUPTED`                                        | corrompido           |
| `UNEXPECTED_INPUT_EOF`                                                                                                            | `TRUNCATED_DEMO`                                                                         | `DEMO_CORRUPTED`                                        | corrompido           |
| `DECOMPRESSION_FAILED`, `ZSTD_RESERVED_BLOCK`, `ZSTD_RESERVED_BIT`, `ZSTD_BLOCK_TOO_LARGE`, `NOT_ZSTD_DATA`, bzip2 `CRC_MISMATCH` | `DECOMPRESSION_FAILED` / `CRC_MISMATCH`                                                  | `DEMO_CORRUPTED`                                        | corrompido           |
| `DECODE_CANCELLED`                                                                                                                | `NORMALIZE_CANCELLED`                                                                    | `DECODE_CANCELLED`                                      | cancelado            |
| — (relógio do normalizer)                                                                                                         | `NORMALIZE_TIMEOUT`                                                                      | `DEMO_TIMEOUT`                                          | tempo limite         |
| —                                                                                                                                 | `NOT_A_CS2_DEMO`, `HTML_RESPONSE`, `DEMO_TOO_SMALL`, `UNSUPPORTED_ARCHIVE`, `EMPTY_FILE` | `NOT_A_CS2_DEMO` / `UNSUPPORTED_ARCHIVE` / `EMPTY_FILE` | não suportado        |

- O código técnico fica em `DemoFileError.detail` (ex.: `CHECKSUM_MISMATCH:ZSTD_CHECKSUM_MISMATCH`).
- A mensagem do erro é só o código. Sem stack, caminho ou conteúdo (teste).
- Toda mensagem de interface termina com `({code})`, para suporte.
- UI: o painel FACEIT e as listas Gamers Club e Steam usam a categoria e caem na mensagem anterior quando o código não é de arquivo.
- Contratos preservados:
  - o servidor aceita qualquer `[A-Z0-9_]{2,64}` em `acquisition_error` (`gcImport.functions.ts:357`, `steamAutoImport.functions.ts:634`), então os códigos novos não exigem migration;
  - `DECOMPRESSION_FAILED` continua no tipo, por compatibilidade.
- **Mudança de contrato visível:** demo truncada passa de `NOT_A_CS2_DEMO` para `DEMO_CORRUPTED`.

### 1.3 Worker: sem fallback silencioso depois de iniciar

- `zstd.worker.ts` e `bunzip2.worker.ts` agora enviam `{type:"started"}` antes de decodificar.
- `workerRun.ts` só devolve `WORKER_UNAVAILABLE`, o que permite decodificar no thread principal, se o Worker falhar **antes** disso.
- Teste: com o mesmo input válido, falha antes do `started` decodifica no thread principal (`CHECKSUM_VERIFIED`); falha depois do `started` dá erro `DECOMPRESSION_FAILED`. Nos dois casos `terminate()` é chamado.

### 1.4 Achado novo: custo por bloco do fzstd e alocação da janela (provado)

Duas propriedades do `fzstd` 0.1.1:

1. O decodificador em streaming copia a janela inteira após **cada** bloco (`node_modules/fzstd/lib/index.js:739`, `cpw(this.s.w, 0, blk.length)`).
2. Ele aloca a janela a partir do cabeçalho do frame (`rzfh`, até cerca de 2 GB).

Medido em Node, 20.000 blocos:

| Janela | Bloco de 0 B  | Bloco de 1 B | Bloco de 1 KiB |
| ------ | ------------- | ------------ | -------------- |
| 2 MiB  | 0,73 µs/bloco | 49 µs/bloco  | 54 µs/bloco    |
| 8 MiB  | 0,17 µs/bloco | 348 µs/bloco | 349 µs/bloco   |

No Edge 159 físico, 1 bloco de dados + 16 M blocos vazios com janela de 2 MiB **não terminou em 180 s** e caiu no timeout. Esse é o primeiro run físico, commit `62c16eab`.

Correções em `zstdDecode.ts`, feitas na varredura, antes de qualquer alocação ou decode:

| Limite                                   | Valor                | Justificativa                                                                                                                                                        |
| ---------------------------------------- | -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `MAX_ZSTD_WINDOW`                        | 128 MiB              | limite padrão do decodificador de referência (`ZSTD_WINDOWLOG_LIMIT_DEFAULT` 27)                                                                                     |
| `MAX_ZSTD_COPY_WORK` (Σ blocos × janela) | 256 GiB              | ~11 s a ~24 GB/s; um demo de 1,5 GB em blocos de 128 KiB passa até janela de 16 MiB. Uma demo real comprimida com `zstd -3` usou janela de 2 MiB (`wd` 0x58, medido) |
| `PIECE_COPY_WORK` por push               | 4 GiB                | um push ao decoder fica em ~0,2 s, então o cancelamento continua rápido mesmo com blocos minúsculos                                                                  |
| `Block_Maximum_Size`                     | min(janela, 128 KiB) | RFC 8878; antes só 128 KiB                                                                                                                                           |

### 1.5 Lint dos bundles gerados

- O primeiro CI do head `56516e5c` falhou no `eslint .`: 790 erros `prettier/prettier`, só nos bundles gerados dos harnesses.
- As execuções locais anteriores tinham passado porque um `eslint --fix` havia formatado os bundles antes de serem regenerados. Erro de processo meu, não do código.
- Correção: `eslint.config.js` passa a ignorar `scripts/hybrid-parser/normalizer-browser/physical/**` e `scripts/hybrid-parser/normalizer-realdemo/normalizer-realdemo.mjs` (gerados por `build-physical.mjs`/`build.mjs`), como já faz com `public/client-parser/demoparser2/0.42.0/demoparser2.js`.
- Os fontes (`physical.ts`, `cli.ts`, `run.mjs`) continuam no lint.

### 1.6 Timeout aplicado pelo próprio decoder (missão final, commit `7aa247b0`)

- **Problema provado:** no Edge 159 físico, um `setTimeout` de 150 ms da página disparou aos 37.303 ms. Timers da página podem ser estrangulados por aba em segundo plano, economia de energia ou modo eficiência.
- **Correção:** o orçamento de tempo do `normalizeDemo` agora também é aplicado pelo próprio decoder, com `performance.now()`, sem timer:
  - zstd: em cada pausa da varredura e a cada pedaço;
  - bzip2: a cada bloco, no Worker e no fallback;
  - gzip: após cada leitura.
  - Estouro → `DECODE_TIMEOUT` / `DEMO_TIMEOUT` → `NORMALIZE_TIMEOUT`, com o código de origem em `detail`.
  - O timer da página continua como reserva e ainda termina o Worker.
- **Teste Node:** com `setTimeout` congelado por fake timers (página totalmente estrangulada), o `normalizeDemo` ainda falha com `NORMALIZE_TIMEOUT`, `detail` `DECODE_TIMEOUT`. Também cobertos: Worker que reporta `DECODE_TIMEOUT` é terminado; fallbacks bzip2 e gzip respeitam o orçamento.
- **Teste físico, aba em segundo plano** (aba do harness oculta por outra aba ativa, `visibilitychange: hidden` registrado):

| Navegador  | Timeout 150 ms, zstd 64 MiB                     | Timeout 150 ms, varredura 16 M blocos | Antes (1.1.2 sem esta correção) |
| ---------- | ----------------------------------------------- | ------------------------------------- | ------------------------------- |
| Chrome 159 | rejeitou em 322 ms (mensagem `error` do Worker) | 212 ms                                | ~1.000 ms (aba visível)         |
| Edge 159   | rejeitou em 229 ms                              | 196 ms                                | 37.303 ms e ~1.000 ms           |

- Nesses runs o **cancelamento** levou ~1.000 ms porque o próprio harness agenda o `abort()` com `setTimeout`, que é estrangulado. Atraso do harness, não do normalizer.
- **Janela minimizada:** NOT TESTED (a automação disponível não minimiza janelas).
- **Limitação que permanece:** com o navegador inteiro suspenso (aba descartada pelo navegador, sistema em suspensão) nenhum código roda. Nesse caso o processamento simplesmente não avança e é refeito ao voltar.

## 2. Limites de recursos

### 2.1 Excedente máximo de saída: prova

Invariante: antes de cada push, `total ≤ cap`; caso contrário o push anterior já teria lançado erro.

Um pedaço é fechado assim que `pieceBound ≥ PIECE_OUTPUT_BUDGET`, onde `pieceBound` soma `size` para blocos raw/RLE e `BLOCK_MAX` para blocos comprimidos. Logo, antes do último bloco, `pieceBound < BUDGET`, e depois dele `pieceBound < BUDGET + BLOCK_MAX`. A saída de um pedaço é ≤ `pieceBound`.

Os pedaços terminam em fronteira de bloco e têm mais de 18 bytes, salvo o último, que vai com `final`. Por isso o `fzstd` não guarda nada para o push seguinte (`push`: ramos `ncs < 18` e `this.z`).

Conclusão: saída total ≤ `cap + BUDGET + BLOCK_MAX − 1`. Os novos fechamentos por trabalho (`PIECE_COPY_WORK`) e a pré-checagem exata só antecipam o fechamento; o limite não foi aumentado. Teste: bomba de blocos comprimidos sem tamanho declarado → excedente ≤ 4 MiB + 128 KiB (medido na 1.1.1: 224 kB).

### 2.2 Varredura de frames

| Regra                                                                                        | Teste                                                                           |
| -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| 65.536 frames                                                                                | `normalizerResourceLimits`, `normalizerErrors` (bytes reais)                    |
| pausa a cada 16.384 blocos; AbortSignal; decode não começa após cancelar                     | `normalizerResourceLimits` (3 pausas, 0 decoders)                               |
| concatenados, skippable, truncados, lixo final, bits e blocos reservados, raw/RLE/compressed | fixtures SIMULATED + `normalizerErrors`                                         |
| janela > 128 MiB recusada sem alocar                                                         | `normalizerErrors`                                                              |
| trabalho de cópia > 256 GiB recusado na varredura                                            | `normalizerErrors`, `normalizerResourceLimits` (4 M blocos com janela de 2 MiB) |
| bloco maior que a janela                                                                     | `normalizerErrors`                                                              |
| push limitado a 4 GiB de cópias                                                              | `normalizerResourceLimits` (600 blocos, janela 16 MiB → 3 pushes)               |

### 2.3 Memória

- Buffers de 1 MiB (`ChunkSink`): 4 M blocos vazios dão 1 array e 9 MB de heap; na 1.1 eram 4.000.002 arrays e 789 MB.
- Cópias do arquivo inteiro: `decompressZstd` e `decompressReplay` fazem **uma** cópia da entrada comprimida (`input.slice().buffer`) para transferi-la ao Worker. O chamador mantém a sua. Isso é risco aceito, abaixo.
- Após o cancelamento, o Worker é terminado e os chunks ficam presos só à Promise rejeitada.

### 2.4 Cancelamento

Coberto por `normalizerCancellation` (16), `normalizerResourceLimits` (12), o harness Chromium e o harness físico (abaixo). Nada se apoia só em `Promise.race`: o sinal interno aborta o decoder, o Worker é terminado, o leitor gzip é cancelado e a varredura para na pausa seguinte.

## 3. Testes executados (commit `2ffbe6db`, Linux cloud workspace, Node 22)

| Comando                                                                                                    | Resultado                                      |
| ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| `npx vitest run src/lib/importer/__tests__/normalizeDemo.test.ts`                                          | 56/56                                          |
| `… xxh64.test.ts`                                                                                          | 22/22 (vetores inalterados)                    |
| `… normalizerCancellation.test.ts`                                                                         | 16/16                                          |
| `… normalizerResourceLimits.test.ts`                                                                       | 12/12                                          |
| `… normalizerErrors.test.ts` (novo)                                                                        | 22/22                                          |
| `npx vitest run src/lib/importer src/lib/steam src/components/integrations src/lib/hybrid-parser src/i18n` | 454/454 (37 arquivos)                          |
| idem + `src/lib/pipeline`                                                                                  | 1.600 passaram; 1 falha do ambiente (abaixo)   |
| `npx vitest run` (completo, commit `8335b61e`)                                                             | 4.737 passaram; 1 falha do ambiente; 2 skipped |
| `npx tsc --noEmit`                                                                                         | 0 erros                                        |
| `npx eslint .`                                                                                             | 0 erros (125 avisos preexistentes)             |

**Falha do ambiente, não declarada como aprovada:** `uploadLifecycleConcurrency.integration.test.ts` falha porque `initdb` não existe neste workspace (`setpriv … initdb` exit 127). No CI ele roda com PostgreSQL. A evidência para os gates obrigatórios é o CI (seção 6).

## 4. Navegadores

| Navegador             | Ambiente                                            | Resultado                                                                                                                                                                                     | Evidência                                                                   |
| --------------------- | --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Chromium 158 headless | workspace Linux, Playwright                         | **PASS**: 48/48 casos; 6/6 veredictos de cancelamento (CPU do Chrome 40–90 ms em 1,5 s após cancelar/timeout; Worker fechado em 1–57 ms); Workers 32/32 fechados                              | `scripts/hybrid-parser/normalizer-browser/results.json` (commit `2ffbe6db`) |
| Chrome 159 físico     | Windows, PC do dono (20 threads, `deviceMemory` 16) | **PASS** (commit `2ffbe6db`): 45/45; versão 1.1.2 em todos; `<input type=file>` + 96 MiB; cancelamento e timeout sem progresso depois da rejeição e 0 heartbeats do Worker na janela de 1,5 s | harness `physical.ts`, executado pela extensão                              |
| Edge 159 físico       | mesmo PC                                            | **PARTIAL**: run 1 (`2ffbe6db`) 44/45; run 2 (`2ffbe6db`) 45/45. A falha do run 1 está descrita abaixo                                                                                        | idem                                                                        |
| Firefox               | —                                                   | **NOT TESTED**: não há Firefox conectado à automação                                                                                                                                          | —                                                                           |
| Safari                | —                                                   | **NOT TESTED**: não há ambiente macOS                                                                                                                                                         | —                                                                           |

**Falha do run 1 no Edge (`zstd-64MiB-timeout`):**

- O timeout de 150 ms disparou aos 37.303 ms.
- Chegou 1 heartbeat 60 ms após a rejeição; o controle emite ~1 a cada 100 ms, e não houve outros nos 1,5 s seguintes.
- Nesse run, timers e Worker estavam fortemente estrangulados pelo Edge. No run 2, timers em ~1 s; em outros probes, cancelamento em ~1.000 ms em vez de 150 ms.
- Isso prova que **o timeout do normalizer depende do relógio da página**: sob estrangulamento do navegador ele dispara tarde. Quando dispara, o Worker para.
- **Hipótese não provada:** o 1 heartbeat é uma mensagem postada antes do `terminate()` e entregue com atraso.

O harness físico mede heartbeats via BroadcastChannel, porque `/proc` não está disponível no Windows. A memória do Worker não é mensurável por esse canal: **NOT TESTED** no físico. O heap da página ficou em 404–477 MB.

**Não testado no físico:** seleção manual pelo usuário (foi usado `DataTransfer` em `<input type=file>`) e a continuidade do fluxo de importação dentro do app. O app com este PR não está publicado e a missão proíbe publicar.

## 5. Demos reais (privadas, no PC do dono)

Execução por `normalizer-realdemo.mjs` (sha256 do bundle `0e5977bd…` na `2ffbe6db`; `22bfe7ad…` na `8335b61e`), dentro da VM do app desktop, na pasta Downloads conectada.

- As demos nunca saíram da máquina.
- Variantes comprimidas foram criadas em pasta temporária e apagadas.
- Só hashes, tamanhos e métricas foram registrados.
- Ambiente: 4 vCPU, 4 GB RAM (simulação conservadora de 4 GB).

| Entrada (rótulo do dono)                               | Formato | Resultado                                                        | SHA-256 normalizado                         |
| ------------------------------------------------------ | ------- | ---------------------------------------------------------------- | ------------------------------------------- |
| "faceit" `.dem` 186.610.897 B                          | dem     | OK, 2,0 s, pico 410 MB                                           | `484af2ec…7234b4a` = `sha256sum` do arquivo |
| mesma, `zstd -3 --check` (138.796.368 B, janela 2 MiB) | zstd    | OK `CHECKSUM_VERIFIED`, 6,5–6,9 s, pico 410–677 MB, versão 1.1.2 | `484af2ec…` (igual)                         |
| mesma, `zstd -3 --no-check`                            | zstd    | OK `UNVERIFIED`, 6,2 s                                           | `484af2ec…` (igual)                         |
| mesma, `gzip -6`                                       | gzip    | OK `TRAILER_VERIFIED`, 3,4 s                                     | `484af2ec…` (igual)                         |
| "GC" `.dem` 150.930.362 B                              | dem     | OK, 1,6 s                                                        | `f87fa5df…df9aae06f5ab` = `sha256sum`       |
| mesma, `bzip2 -9` (106.159.010 B)                      | bzip2   | OK `CRC_VERIFIED`, 15,0 s, pico 593 MB                           | `f87fa5df…` (igual)                         |
| cache112 `.dem`                                        | dem     | OK, 1,2 s                                                        | `985f5b78…51daa5` = `sha256sum`             |
| zstd com checksum, 1 bit invertido                     | zstd    | `CHECKSUM_MISMATCH`                                              | —                                           |
| zstd com checksum, truncado 1.000 B                    | zstd    | `TRUNCATED_DEMO`                                                 | —                                           |
| zstd sem checksum, 1 bit invertido                     | zstd    | aceito **`UNVERIFIED`**, SHA diferente (`7d3953c3…`)             | regra preservada: nunca `CHECKSUM_VERIFIED` |
| bzip2, 1 bit invertido                                 | bzip2   | `CRC_MISMATCH`                                                   | —                                           |

**NOT TESTED:**

- Contêineres originais das plataformas: `.dem.zst` baixado da CDN da FACEIT e `.dem.bz2` baixado da Valve. Os arquivos na máquina já estão descompactados; os contêineres acima foram recomprimidos localmente com o conteúdo real.
- A origem de cada arquivo é a indicada pelo nome dado pelo dono; não foi verificada.
- Upload e processamento pelo Server Parser: proibidos nesta missão.

## 6. Fluxo de importação (auditoria de código, sem alteração)

`arquivo → normalizeDemo (prepareDemoBytes, hash:false) → File(chunks, nome neutro .dem) → submitDemo → sha256Hex(File) → createDemoUpload → upload resumível privado → enqueueDemoJob → Server Parser 2.0`

- FACEIT: `faceit.ts:58–66`; GC: `gamersclub.ts:323–331`; Steam: `acquire.ts:233–246`. Os três usam `submitDemo` (`MatchImporter.tsx:255–262`; `SteamAutoImport.tsx:383`; `client.ts:107`).
- Detecção por bytes (`detectFormat`). O nome de origem nunca é usado; o arquivo enviado tem nome neutro.
- O hash do upload é calculado sobre o `.dem` normalizado (`client.ts:96`), e é esse `.dem` que o Server Parser recebe.
- O original não é sobrescrito: só há leitura, e a variante normalizada é um `File` novo.
- O normalizer não publica nada, não escreve no banco e não cria autoridade paralela. Nenhum módulo do normalizer importa `client-parser`, `browser-official` ou `hybrid-parser`.
- Browser Parser e shadow continuam desligados; nenhuma flag foi alterada.

## 7. Matriz

| Item                                                             | Estado                                                                |
| ---------------------------------------------------------------- | --------------------------------------------------------------------- |
| Versionamento 1.1.2                                              | PASS                                                                  |
| Mapeamento de erros e mensagens (5 categorias, 5 idiomas)        | PASS                                                                  |
| Sem fallback silencioso após iniciar o Worker                    | PASS                                                                  |
| Varredura cooperativa e cancelável                               | PASS                                                                  |
| Excedente ≤ BUDGET + BLOCK_MAX (prova + teste)                   | PASS                                                                  |
| Janela/trabalho do fzstd limitados                               | PASS                                                                  |
| Memória (buffers agrupados, Workers liberados)                   | PASS (headless/Node); NOT TESTED a memória do Worker no físico        |
| `.dem` / `.dem.bz2` / `.dem.zst` / `.dem.gz`: fixtures SIMULATED | PASS                                                                  |
| Os mesmos formatos com conteúdo real, recomprimido localmente    | PASS                                                                  |
| Contêineres originais das plataformas                            | NOT TESTED                                                            |
| Chromium headless                                                | PASS                                                                  |
| Chrome físico                                                    | PASS                                                                  |
| Edge físico                                                      | PARTIAL (1 de 2 runs com timeout atrasado pelo navegador)             |
| Firefox / Safari                                                 | NOT TESTED                                                            |
| Fluxo completo de importação no app                              | NOT TESTED (app não publicado)                                        |
| Testes locais                                                    | PASS, exceto falha do ambiente `initdb` (não declarada como aprovada) |
| CI / F553 / Main required gates                                  | ver PR #646 (head final)                                              |
| Produção                                                         | INALTERADA: `75ee3219`, código 1.1                                    |

## 8. Riscos restantes

1. **Timeout sob estrangulamento:** o timeout usa `setTimeout` da página; no Edge disparou com até 37 s de atraso. Não afeta a correção, que continua com o Worker terminado.
2. **zstd sem checksum:** frames sem checksum ficam `UNVERIFIED`. Não se sabe se os `.dem.zst` reais da FACEIT trazem checksum (contêiner original NOT TESTED).
3. **Cópia da entrada:** uma cópia da entrada comprimida é feita para o Worker. Para 1,5 GB, o pico é aproximadamente entrada + cópia + saída.
4. **fzstd O(janela) por bloco:** está limitado a 256 GiB de cópias (~11 s). Um arquivo legítimo com janela grande (`--long`) e muitos blocos pode ser recusado como `LIMIT_EXCEEDED`.
5. **Firefox e Safari** não foram homologados.

## 9. Procedimento recomendado para o release (depende de autorização)

1. Revisar o PR #646 e confirmar CI, F553 e Main required gates verdes no head final.
2. Mesclar sem deploy do Railway (o PR não toca caminhos observados pelo Railway).
3. Publicar no Lovable e confirmar em gamepro.network:
   - `x-deployment-id` novo;
   - presença de `ZSTD_LIMIT_EXCEEDED` e `"1.1.2"` no bundle;
   - Workers publicados com as fixtures SIMULATED do commit, como foi feito na 1.1.
4. Fazer uma importação real FACEIT, uma Steam e uma GC pela extensão, em conta de teste, para medir os contêineres originais.
5. Rollback: `git revert` do merge e nova publicação (sem banco, sem Railway).

## 10. Release em produção (missão final, 2026-12-15)

### 10.1 Estado inicial (auditado antes de qualquer alteração, ~08:43 UTC)

| Componente            | Estado                                                                                                      | Evidência                                                      |
| --------------------- | ----------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| PR #646               | aberta, não draft, não mesclada, base `main`, `mergeable_state: clean`, 0 reviews, 0 comentários, 0 threads | API do GitHub (`pulls/646`, `/reviews`, `/ccr/review_threads`) |
| Branch / head         | `34293f54a916`; o commit informado é o head; nenhum commit posterior                                        | `git merge-base --is-ancestor`, `git log`                      |
| Main                  | `3424de4fc4eb`; a branch não está atrás da main (0 commits)                                                 | `git rev-list`                                                 |
| CI                    | os 5 gates success em `34293f54` (run 49493704017)                                                          | check-runs                                                     |
| Lovable               | `latest_commit_sha` `3424de4f`                                                                              | `get_project`                                                  |
| Produção              | gamepro.network `x-deployment-id` `75ee3219` (1.1)                                                          | fetch no domínio                                               |
| Railway               | `5808f41e` SUCCESS (#636)                                                                                   | `list-deployments`                                             |
| Browser Parser/shadow | fora do bundle e sem flags alteradas                                                                        | varredura do bundle (10.4)                                     |

### 10.2 Correções desta missão

- **Timeout aplicado pelo decoder** (`7aa247b0`, seção 1.6), em resposta ao achado dos 37 s no Edge.
- **Documentação** (`c4d941b9`).
- Nenhuma outra alteração de código. Os demais itens da revisão (versão, erros, Workers, limites zstd, prova do excedente) foram reconferidos no código e pelos testes, sem mudança.

### 10.3 Merge

| Item                               | Valor                                                                                                                            |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Head validado                      | `c4d941b98a94`                                                                                                                   |
| Gates nesse head (run 49502245651) | Web tests / lint / build ✔, CS2 parser tests ✔, Contract-sensitive parser tests ✔, F553 R11.2 EXECUTION ✔, Main required gates ✔ |
| Merge                              | merge commit, travado no SHA validado (`sha=c4d941b9`)                                                                           |
| SHA do merge                       | `24fdf409e72a22adb63b053aef4f83363544d6c7`                                                                                       |
| Conferência                        | árvore de `main` = árvore de `c4d941b9` (`git rev-parse ^{tree}`); `NORMALIZER_VERSION = "1.1.2"` em `main`                      |

### 10.4 Publicação

| Item                       | Valor                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lovable sincronizado       | `latest_commit_sha` = `24fdf409`                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Publicações solicitadas    | `e768a65d` (09:24 UTC; nunca foi servida); `2ae00d96` (09:33; servida em gameprohub.lovable.app); `1dcb1301` (10:03)                                                                                                                                                                                                                                                                                                                                       |
| Servido em gamepro.network | `x-deployment-id` **`1dcb1301-1b4a-5c19-8824-7aeecb3dc069`**, entry `index-BTZtpqQe.js` (Chrome físico, edge Cloudflare GRU, ~10:20 UTC)                                                                                                                                                                                                                                                                                                                   |
| Observação (causa provada) | O painel do app desktop continuou recebendo `75ee3219` porque tinha o cookie `__dpl`, que fixa a sessão na publicação anterior (proteção de versão da hospedagem). No mesmo painel, às 10:31 UTC: `fetch` **sem** cookies → `1dcb1301`; **com** cookies → `75ee3219`. Visitantes novos recebem a 1.1.2 na hora. Sessões já abertas migram quando o `__dpl` expira ou é renovado. O tempo de expiração não é visível pelo `document.cookie`: **não medido** |
| Versão no bundle           | `useExternalLinks-azbg-zqR.js` contém `` `1.1.2` `` e `ZSTD_LIMIT_EXCEEDED`, `ZSTD_WINDOW_TOO_LARGE`, `ZSTD_DECODE_WORK_EXCEEDED`, `DECODE_TIMEOUT`, `DEMO_CORRUPTED`, `LIMIT_EXCEEDED`; `i18n` contém `m3.demoerr.*`                                                                                                                                                                                                                                      |
| Workers                    | `zstd.worker-C5Wzoo4X.js` e `bunzip2.worker-Df78etAf.js` referenciados e servidos                                                                                                                                                                                                                                                                                                                                                                          |
| Browser Parser             | nenhum de `pyodide`, `cs2parser`, `browser-cs2parser-adapter`, `demoparser2_bg`, `browserOfficial` nos 339 chunks alcançáveis                                                                                                                                                                                                                                                                                                                              |
| Erros de carregamento      | `/connected-accounts` recarregado: nenhum erro ou exceção no console (Chrome físico)                                                                                                                                                                                                                                                                                                                                                                       |

### 10.5 Testes em produção (gamepro.network, Chrome 159 físico, Workers publicados, fixtures SIMULATED do commit `24fdf409`)

Todos os Workers enviaram `started` antes de responder.

| Caso                                                                  | Esperado                               | Obtido                                                    |
| --------------------------------------------------------------------- | -------------------------------------- | --------------------------------------------------------- |
| zstd com checksum / multiframe / prefixo skippable                    | aceito, `CHECKSUM_VERIFIED`, SHA igual | ✔ (55 / 62 / 61 ms)                                       |
| zstd sem checksum                                                     | aceito, `UNVERIFIED`, SHA igual        | ✔                                                         |
| zstd checksum errado / payload corrompido                             | recusado                               | `ZSTD_CHECKSUM_MISMATCH` ✔                                |
| zstd truncado                                                         | recusado                               | `UNEXPECTED_INPUT_EOF` ✔                                  |
| zstd lixo após frame                                                  | recusado                               | `DECOMPRESSION_FAILED` ✔                                  |
| bomba RLE / bomba com tamanho declarado / bomba sem tamanho declarado | recusada                               | `OUTPUT_TOO_LARGE` ✔ (13 / 27 / 246 ms)                   |
| janela de 256 MiB                                                     | recusada antes de alocar               | `ZSTD_WINDOW_TOO_LARGE` ✔ (19 ms)                         |
| orçamento de 5 ms num decode de 64 MiB                                | timeout pelo próprio Worker            | `DECODE_TIMEOUT` ✔ (169 ms)                               |
| bzip2 / bzip2 multistream                                             | aceito, SHA igual                      | ✔                                                         |
| bzip2 corrompido / truncado                                           | recusado                               | `CRC_MISMATCH` / `UNEXPECTED_INPUT_EOF` ✔                 |
| Extensão Match Importer na conta de teste                             | ativa                                  | `Ativa · v1.3.0`; "Procurar downloads" respondeu sem erro |

### 10.6 Integrações reais

| Integração                                               | Estado         | Motivo exato                                                                                                                                                                                                                                                     |
| -------------------------------------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FACEIT                                                   | **BLOCKED**    | A conta de teste (sessão `teste…@gamepro.academy` no Chrome) tem a FACEIT `zabumba10` conectada, mas com **0 partidas** de CS2. A extensão só oferece um download feito pelo próprio jogador nos últimos 15 minutos. Não usei demo de terceiros: não autorizada. |
| Gamers Club                                              | **BLOCKED**    | "GAMERS CLUB · NÃO CONECTADA" na conta de teste                                                                                                                                                                                                                  |
| Steam                                                    | **BLOCKED**    | "STEAM · NÃO CONECTADA" na conta de teste (exige vínculo e códigos de autenticação do dono)                                                                                                                                                                      |
| Upload → job → Server Parser 2.0 com arquivo normalizado | **NOT TESTED** | Depende das três linhas acima. O upload manual em `/upload` não usa o normalizer e está congelado por decisão do dono. Server Parser em `5808f41e`, inalterado                                                                                                   |

**Ações do dono para fechar:**

1. Na conta de teste, no Chrome com a extensão: baixar a demo de uma partida FACEIT da própria conta conectada e clicar em "Enviar" em Contas Conectadas.
2. Conectar Gamers Club e Steam na conta de teste.
3. Acompanhar o job até `processed`.

### 10.7 Matriz final

| Item                                                                            | Estado                                                                                                         |
| ------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Versão 1.1.2 no código, nos testes e no bundle publicado                        | PASS                                                                                                           |
| Erros categorizados, 5 idiomas, códigos técnicos preservados                    | PASS                                                                                                           |
| Workers (`started`, sem fallback após iniciar, terminados, listeners removidos) | PASS                                                                                                           |
| Limites zstd (janela, trabalho, bloco, frames, expansão, saída)                 | PASS                                                                                                           |
| Excedente ≤ BUDGET + BLOCK_MAX (prova + teste)                                  | PASS                                                                                                           |
| Cancelamento                                                                    | PASS (Node, Chromium, Chrome e Edge físicos)                                                                   |
| Timeout com aba em segundo plano                                                | PASS (Chrome e Edge físicos, aplicado pelo decoder)                                                            |
| Timeout com janela minimizada                                                   | NOT TESTED                                                                                                     |
| Chromium headless                                                               | PASS (48/48)                                                                                                   |
| Chrome físico                                                                   | PASS                                                                                                           |
| Edge físico                                                                     | PASS após a correção (2 runs em segundo plano/visível); o run anterior à correção fica registrado como PARTIAL |
| Firefox / Safari                                                                | NOT TESTED                                                                                                     |
| Seleção manual de arquivo pelo usuário                                          | NOT TESTED (só `DataTransfer` em `<input type=file>`)                                                          |
| Formatos com conteúdo real recomprimido localmente                              | PASS                                                                                                           |
| Contêineres originais das plataformas                                           | NOT TESTED                                                                                                     |
| Merge #646                                                                      | PASS (`24fdf409`)                                                                                              |
| Publicação Lovable / gamepro.network                                            | PASS (`1dcb1301` no Chrome físico), com a ressalva de 10.4                                                     |
| Workers publicados, smoke em produção                                           | PASS                                                                                                           |
| FACEIT / Gamers Club / Steam reais                                              | BLOCKED                                                                                                        |
| Processamento oficial de um arquivo normalizado                                 | NOT TESTED                                                                                                     |
| Railway, banco, migrations, extensão, Server Parser                             | inalterados                                                                                                    |

### 10.8 Rollback

1. Abrir um PR com `git revert -m 1 24fdf409` (sem reescrever histórico) e esperar os 5 gates.
2. Mesclar e publicar no Lovable. Conferir em gamepro.network:
   - `x-deployment-id` novo;
   - bundle sem `` `1.1.2` ``;
   - Workers funcionando com as fixtures do commit revertido.
3. Smoke da página Contas Conectadas.
4. Não mexer em banco, Railway nem Server Parser: esta mudança não os tocou.
5. Preservar este relatório e as evidências.
