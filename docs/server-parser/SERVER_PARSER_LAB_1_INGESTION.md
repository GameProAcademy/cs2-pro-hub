# CS2 PRO — Server Parser Lab 1.0 — Fase 8: ingestão

Escopo: auditoria apenas.

Não foram alterados:

- upload;
- extensão Chrome;
- Storage;
- PGMQ;
- Lovable;
- Supabase.

O motor B muda somente código **dentro do processo filho do parser**. Os contratos de entrada (demo) e saída (resultado JSON) são os mesmos, byte a byte.

## Caminho de uma demo até o parser (código em `services/cs2-demo-parser`, commit 4f7466ec)

1. **Envio:** upload normal ou extensão Chrome. O envio grava a demo no Storage e enfileira o job.
   - Esse trecho é fora do worker e não foi tocado.
2. **Claim:** `worker.durable_consumer_loop` pede `claim` à ponte.
   - Sem job, dorme `DEMO_QUEUE_POLL_SECONDS` (5 s).
   - É serial: um job por processo.
3. **Download:** `app._download`.
   - Somente HTTPS e sem redirects.
   - Download em stream, com SHA-256 incremental.
   - Teto de `MAX_DEMO_BYTES` (1500 MiB) e timeout de `DOWNLOAD_TIMEOUT_SECONDS` (120 s).
   - O tamanho é conferido contra o `file_size` do claim.
4. **Validação:** `demo_integrity.validate_demo_structure`.
5. **Parse:** `parser_isolated.parse_demo_file_isolated`.
   - O parse roda num processo filho próprio, com timeout `PARSE_TIMEOUT_SECONDS` (240 s), limite de memória opcional (`PARSER_CHILD_MEMORY_BYTES`) e morte junto com o pai (`PR_SET_PDEATHSIG`).
   - **Só esta etapa muda no motor B.**
6. **Persistência:**
   - `build_hot_payload`;
   - `RawArtifactWriter`, que envia o RAW em chunks pela ponte;
   - `heartbeat` final e `complete`.

## Efeito do motor B na ingestão

- **O que muda:** o tempo da etapa 5 cai e o pico de memória do filho cai (números em `SERVER_PARSER_LAB_1_FINAL_REPORT.md`).
- **O que não muda:** as etapas 1–4 e 6.
  - A saída do filho é idêntica byte a byte (`SERVER_PARSER_LAB_1_EQUIVALENCE.md`).
  - Portanto HOT, RAW, CANONICAL e Metrics recebem a mesma entrada.
- **Upload e extensão:** o caminho de envio não passa pelo código alterado.
  - Isso é comprovado pelo diff do PR: só há arquivos em `lab/` e `docs/`.
  - Não houve teste ponta a ponta da extensão: o motor B não foi promovido (ver relatório final).

## Gargalos observados (produção, 45 dias, banco Lovable Cloud)

- 28 jobs: 24 processados, com média de 47,1 s e máximo de 106,8 s; 4 `blocked_raw_audit`.
- Volume baixo. Com esse volume, não há fila acumulada que justifique mudar a ingestão.
- O tempo de parse domina o job (ver `SERVER_PARSER_LAB_1_AUDIT.md`).
