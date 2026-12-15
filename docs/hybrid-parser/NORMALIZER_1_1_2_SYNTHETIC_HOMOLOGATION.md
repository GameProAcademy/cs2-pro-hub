# Normalizer 1.1.2 → Server Parser 2.0 — homologação sintética de produção

Data: 2026-12-15 · PR #648 (branch `test/normalizer-e2e-server-parser`) · `main` auditado: `9eabb410`.

Limite de validação, permanente até os primeiros usuários: **não há partida real FACEIT, Gamers
Club ou Steam nesta homologação.** Tudo abaixo usa a fixture pública fixada e contêineres
sintéticos. Nenhuma linha deste documento afirma compatibilidade real com uma plataforma.

## 1. Fatos comprovados

### 1.1 Estado auditado (somente leitura)

| Item                       | Evidência                                                                                                                                                                                                                                                                                                                                                       |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #646                       | merged 2026-12-15T09:22:53Z, merge `24fdf409e72a`                                                                                                                                                                                                                                                                                                               |
| #647 (docs)                | merged 2026-12-15T10:55:08Z, merge `9eabb4109ecc` = `main`                                                                                                                                                                                                                                                                                                      |
| Gates em `main` `9eabb410` | Web tests/lint/build, CS2 parser tests, Contract-sensitive, Security pgTAP, Queue semantics, Queue recovery E2E: sucesso. H.3-E activation gate: falha **pré-existente** (também falha em `24fdf409`, `3424de4f`, `fc00f5a3`), não relacionada ao Normalizer                                                                                                    |
| Lovable                    | `latest_commit_sha` `9eabb410`; publicado; gamepro.network serve `x-deployment-id` `1dcb1301` (visitante sem cookie), entrada `index-BTZtpqQe.js`                                                                                                                                                                                                               |
| Bundle de produção         | varredura de 270 arquivos JS a partir da entrada: `1.1.2` e os códigos `ZSTD_LIMIT_EXCEEDED`/`DEMO_TIMEOUT` em `useExternalLinks-azbg-zqR.js`; Workers `zstd.worker-C5Wzoo4X.js` e `bunzip2.worker-Df78etAf.js`; **zero** ocorrências de Browser Parser (`demoparser2_bg`, `browser-parser`, `BROWSER_PARSER`, `parser_shadow`); zero `service_role`/`sk_live_` |
| Railway                    | serviço `cs2-demo-parser`, deployment `5808f41e` SUCCESS, sem deploy novo; `/health` `{"status":"ok"}`; `/version` demoparser2 `0.42.2`, `contract_version` 1, commit `d8d76880`, `declared_revision_matches` true; logs só com `/health` e `/version` 200                                                                                                      |
| Fila de produção           | `pgmq.q_demo_parse` 0 pendentes, 137 arquivadas; `demo_jobs`: processed 38, failed 18, blocked_raw_audit 12, cancelled 1; último job 2026-12-14 21:37:18 UTC. Nenhum job de produção criado por esta missão                                                                                                                                                     |
| Console                    | os únicos erros no painel `/admin` foram CORS das próprias consultas de auditoria a outras origens; nenhum erro da aplicação                                                                                                                                                                                                                                    |

### 1.2 Testes do Normalizer (local, `main` + esta branch)

`npx vitest run src/lib/importer/__tests__`: 11 arquivos, **188/188**. Suítes do Normalizer:
`normalizeDemo` 56, `xxh64` 22, `normalizerCancellation` 20, `normalizerResourceLimits` 12,
`normalizerErrors` 22. Escopo ampliado (importer, steam, integrations, i18n, hybrid-parser): 36
arquivos, 434/434. ESLint e Prettier limpos nos arquivos tocados; `tsc --noEmit` exit 0.

| Item da missão        | Teste (arquivo > nome)                                                                                                                        | Resultado |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| DEM                   | `normalizeDemo` > casos `dem` / `refuses dem_truncated` / `dem_too_small`                                                                     | PASS      |
| Zstd com checksum     | `faceit_zst_checksum → same normalized demo and SHA-256`; integridade `CHECKSUM_VERIFIED`                                                     | PASS      |
| Zstd sem checksum     | casos `faceit_zst*` sem checksum → `UNVERIFIED`                                                                                               | PASS      |
| Multiframe            | `faceit_zst_multiframe`, `faceit_zst_checksum_multiframe`                                                                                     | PASS      |
| Skippable frames      | `faceit_zst_skippable_prefix` (+ integridade)                                                                                                 | PASS      |
| Checksum inválido     | `refuses zst_checksum_wrong`, `zst_checksum_payload_corrupt`                                                                                  | PASS      |
| CRC inválido          | `refuses bz2_corrupt` (CRC_MISMATCH); E2E `bzip2_bad_crc`, `gzip_bad_crc`                                                                     | PASS      |
| Truncado              | `refuses {dem,bz2,gz,zst_checksum}_truncated`                                                                                                 | PASS      |
| Lixo no final         | `refuses zst_trailing_garbage`                                                                                                                | PASS      |
| Limite de expansão    | `refuses {bz2,gz,zst}_bomb`, `zst_compressed_bomb_{fcs,no_fcs}`, `RLE bomb`                                                                   | PASS      |
| Limite de janela      | `window above 128 MiB → LIMIT_EXCEEDED`                                                                                                       | PASS      |
| Memória/processamento | `MAX_ZSTD_FRAMES`, `decode work … above budget`, `PIECE_COPY_WORK`                                                                            | PASS      |
| Timeout               | `normalizeDemo timeout stops the decoder`, `timeout terminates the zstd Worker`, gzip timeout, `decoder enforces its own wall-clock deadline` | PASS      |
| Cancelamento          | `abort after the first slice`, `external cancel terminates the zstd Worker`, `cancel terminates the bzip2 Worker`                             | PASS      |
| Worker indisponível   | `a Worker that cannot start falls back in-thread`                                                                                             | PASS      |
| Falha do Worker       | `a Worker that started and then crashed is NOT retried in-thread`                                                                             | PASS      |
| Arquivo não CS2       | `refuses zip/rar/7z/html_login/json_error/xml_s3_error/random/empty/bz2_not_demo`                                                             | PASS      |
| Códigos e mensagens   | `normalizerErrors` (22): código → normalizador → adaptador → categoria `m3.demoerr.*`                                                         | PASS      |
| Liberação de recursos | `every listener added to the caller's signal is removed`, `output cap cancels the reader`                                                     | PASS      |

Nenhum limite de segurança foi reduzido.

### 1.3 Ponta a ponta sintético Normalizer → Server Parser 2.0

Workflow `Normalizer E2E`, job `Normalizer 1.1.2 -> Server Parser 2.0 (disposable)`, run
`49528951615` em `c6829b79`: **success**. Stack Supabase CLI 2.118.0 descartável com o schema
completo (`db reset --local`), Python 3.12 com o lock com hash do parser.

Fluxo exercido para cada contêiner válido: fixture pública (`test_demo.dem`, 60 601 900 B, SHA-256
`84a1a419…22cb2`, MIT) → contêiner → bundle do Normalizer 1.1.2 → `.dem` normalizado →
SHA-256 = fixture → `reserve_demo_upload` (usuário descartável) → PUT verificado no bucket privado
`demos` → `enqueue_demo_job` → `claim_demo_parse_message` (PGMQ) → GET do Storage com SHA verificado
contra o claim → processo real do parser (demoparser2 0.42.2) → RAW persistido e relido → HOT →
`finish_demo_job_processed` → ACK (arquivamento PGMQ).

Critério de aprovação por caso (código em `scripts/hybrid-parser/normalizer-e2e/run.py`): SHA do
upload = SHA lido pelo worker = SHA da entrada do parser = `demo_jobs.demo_sha256` =
`raw_evidence_artifacts.demo_sha256` = fixture; `parser_result` PASS, versão 0.42.2, RAW presente,
`parser_execution_count` 1, checkpoint `ACKNOWLEDGED`, `demo_jobs.status` `processed` com
`match_id`, um único job por upload, mensagem arquivada e não pendente. Um HTTP 200 não conta.

| Caso                           | Integridade do contêiner                      | Resultado |
| ------------------------------ | --------------------------------------------- | --------- |
| `.dem`                         | NONE                                          | PASS      |
| `.dem.zst` com checksum        | CHECKSUM_VERIFIED                             | PASS      |
| `.dem.zst` sem checksum        | UNVERIFIED                                    | PASS      |
| `.dem.bz2`                     | CRC_VERIFIED                                  | PASS      |
| `.dem.gz`                      | TRAILER_VERIFIED                              | PASS      |
| zstd com 1 bit trocado         | recusado `CHECKSUM_MISMATCH`, nada enviado    | PASS      |
| bzip2 com CRC de bloco trocado | recusado `CRC_MISMATCH`, nada enviado         | PASS      |
| gzip com CRC32 trocado         | recusado `DECOMPRESSION_FAILED`, nada enviado | PASS      |
| zstd cortado ao meio           | recusado `TRUNCATED_DEMO`, nada enviado       | PASS      |

Segundo run, com o resumo por caso no log: `49530530746` em `ee71c8b0` (merge ref do PR
`1a99c3f8`): **success**.

| Caso              | Bytes do contêiner | SHA normalizado = upload = worker = parser | Checkpoint   | Parser      | Jogadores/rounds/eventos | `parser_output_digest` | Job       | RAW | Jobs/upload | PGMQ arquivada/pendente |
| ----------------- | ------------------ | ------------------------------------------ | ------------ | ----------- | ------------------------ | ---------------------- | --------- | --- | ----------- | ----------------------- |
| dem               | 60 601 900         | `84a1a419…`                                | ACKNOWLEDGED | PASS 0.42.2 | 10/10/2752               | `2fdb9d4d2428…`        | processed | 1   | 1           | 1/0                     |
| zstd com checksum | 48 258 036         | `84a1a419…`                                | ACKNOWLEDGED | PASS 0.42.2 | 10/10/2752               | `2fdb9d4d2428…`        | processed | 1   | 1           | 1/0                     |
| zstd sem checksum | 48 258 032         | `84a1a419…`                                | ACKNOWLEDGED | PASS 0.42.2 | 10/10/2752               | `2fdb9d4d2428…`        | processed | 1   | 1           | 1/0                     |
| bzip2             | 47 088 062         | `84a1a419…`                                | ACKNOWLEDGED | PASS 0.42.2 | 10/10/2752               | `2fdb9d4d2428…`        | processed | 1   | 1           | 1/0                     |
| gzip              | 48 909 840         | `84a1a419…`                                | ACKNOWLEDGED | PASS 0.42.2 | 10/10/2752               | `2fdb9d4d2428…`        | processed | 1   | 1           | 1/0                     |

Determinismo: os cinco jobs produziram **um único** `parser_output_digest` e as mesmas contagens.
O digest HOT difere por job porque o HOT carrega a identidade do job/upload/RAW (esperado).
`parser_execution_count` = 1 em todos.

### 1.4 Contrato Normalizer ↔ Server Parser 2.0 (leitura de código)

- O Normalizer entrega só `.dem` PBDEMS2 cru; o hash enviado é o do arquivo normalizado
  (`client.ts` `sha256Hex` → `reserve_demo_upload`).
- O parser rejeita tamanho ou SHA divergentes do reservado (`services/cs2-demo-parser/app.py`
  linhas 106–128) e valida a estrutura PBDEMS2 até o EOF (`demo_integrity.py`
  `validate_demo_structure`). Não há descompressão no servidor: contêineres não chegam ao parser.
- Idempotência/retry: `worker.py` grava `EXECUTION_INTENT` por `durable_execution_id`; um replay
  reconcilia em vez de reprocessar; falha de registro terminal suprime o ACK. Cobertos pelas
  matrizes de corrida/falha do F553 R11.2 e pelo job "Queue recovery end to end", verdes em `main`.

## 2. Hipóteses (não comprovadas)

- Demos reais FACEIT (`.dem.zst`), GC e Steam (`.dem.bz2`) seguem os mesmos formatos dos
  contêineres sintéticos; a compressão real pode usar parâmetros (níveis, janelas, frames) não
  exercitados aqui.

## 3. Evidência ausente

- Partida real FACEIT, GC ou Steam pelo fluxo de produção: **NOT TESTED**.
- Envio pelo Connected Accounts/extensão com arquivo real: **NOT TESTED**.
- Firefox, Safari, janela minimizada, seleção manual de arquivo: **NOT TESTED**.
- Artefato JSON do run (blob do Actions bloqueado na rede desta sessão); o resumo por caso está no
  log do job.

## 4. Componentes protegidos

Sem alteração em Railway, banco de produção, migrations, Server Parser 2.0, Browser Parser,
extensão ou outras aplicações. Os scripts `scripts/f553/r11/*` foram reutilizados sem mudança.
Arquivos alterados: `.github/workflows/normalizer-e2e.yml` (novo, não obrigatório),
`scripts/hybrid-parser/normalizer-e2e/run.py` (novo), `scripts/hybrid-parser/normalizer-realdemo/cli.ts`
e o bundle gerado (opção `NORMALIZER_OUT_DIR`), este documento e os checkpoints. Nenhuma publicação.
