# CS2 PRO — Server Parser Lab 1.1 — Fase 7: procedimento de rollback

**Não executado:** não houve promoção. Este é o procedimento a seguir se um dia o motor B for promovido e precisar ser revertido.

## Referência da versão anterior (conferida no Lab 1.1, somente leitura)

| Item                  | Valor                                                                                                                | Fonte                                                                                                                  |
| --------------------- | -------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Serviço               | `cs2-demo-parser` (`706fa246-a263-484f-a986-c74516be862b`), projeto `aa2176ec-…`, ambiente production (`2385d707-…`) | Railway                                                                                                                |
| Deployment            | `c372485e-b6b4-4209-8c6b-c4d16678b52d`, SUCCESS, "can redeploy · can roll back"                                      | Railway `list-deployments`, 2026-12-14                                                                                 |
| Commit                | `4f7466ec448ed5736ca337224890cd56aae10b85`                                                                           | idem                                                                                                                   |
| Imagem                | `sha256:10ece6806aee6426ddc2bfd52991ed3ed2c2edab1fe059ea0b79b44a7f5e04fd`                                            | `docs/backup-recovery/backup-manifest.json` (PR #619, branch `feat/production-parser-backup-recovery-1-0`, `a6b3f54b`) |
| Dependências          | lock de 30 pacotes com hashes `worker-4f7466ec.requirements.lock.txt`                                                | PR #619                                                                                                                |
| Revisão fixada no app | `DEPLOYED_WORKER_REVISION = "git:4f7466ec…"`                                                                         | `src/lib/pipeline/parser/adapter.ts` linha 55                                                                          |

**Antes de qualquer promoção, registrar também:**

- os valores atuais (só os nomes, nunca os segredos) das variáveis do serviço;
- a configuração (`describe-service`).

Um rollback restaura a imagem, não muda variáveis. Se a promoção mudou `PARSER_REVISION`, o rollback precisa devolvê-la.

## Procedimento

1. **Decidir e registrar o motivo.** Gatilhos (seção 17.5 da missão do Lab 1.0):
   - divergência;
   - falha de parsing;
   - crescimento excessivo de memória;
   - erros novos;
   - falha de fila;
   - problema de ingestão;
   - resultado incorreto.

   Não insistir em manter a versão.

2. **Verificar jobs em andamento.** Consultar `demo_jobs` com status `processing` e o `worker_id`/heartbeat recente (somente leitura). Anotar `job_id`, `attempt` e o estágio.
3. **Evitar perda de jobs.** Não apagar mensagens nem mexer na PGMQ. Um job interrompido pela troca:
   - perde o lease (`pgmq.read` com visibilidade, renovado por `set_vt` no heartbeat);
   - não chama `finalize_demo_parse_message`;
   - volta para a fila quando a visibilidade expira, e é tratado por `recover_stale_demo_jobs` / `reconcile_demo_parse_queue`.

   Se possível, fazer o rollback entre jobs (fila vazia e nenhum `processing`).

4. **Restaurar a versão anterior.**
   - No Railway: rollback do serviço `cs2-demo-parser` para o deployment `c372485e` (opção "roll back" do deployment). Isso reusa a imagem `sha256:10ece680…`.
   - Restaurar `PARSER_REVISION` para `git:4f7466ec448ed5736ca337224890cd56aae10b85`, se tiver sido alterada.
   - Restaurar `DEPLOYED_WORKER_REVISION` / `DEMO_PARSER_EXPECTED_REVISION` no app, se tiverem sido alterados. Isso exige um deploy do app; avaliar a ordem com o dono.
5. **Conferir `/version`.** `GET /version` do serviço deve mostrar:
   - `build.commit = 4f7466ec448ed5736ca337224890cd56aae10b85`;
   - `build.embedded = true`;
   - `declared_revision_matches = true`.
6. **Comprovar o build ativo.**
   - No Railway, o deployment ativo deve ser o rollback de `c372485e`, com status SUCCESS.
   - Opcional: rodar `parser-runtime-attestation.yml` (manual, a partir de `main`).
7. **Confirmar que A voltou a processar.**
   - O próximo job real (ou uma demo pequena enviada pelo dono) termina como `processed`.
   - O ledger H3E91 registra a revisão `git:4f7466ec…`.
   - Nenhum erro novo nos logs (`job_complete_start`, `hot_payload_ready`, `raw_artifact_ready`).
8. **Documentar** num arquivo `SERVER_PARSER_ROLLBACK_<data>.md`:
   - motivo e horário;
   - deployment de origem e de destino;
   - jobs afetados e seu desfecho;
   - conferência de `/version`;
   - primeiro job processado depois do rollback.

## O que **não** fazer no rollback

- Não alterar banco, migrations, Storage, PGMQ nem as políticas de retenção.
- Não reprocessar jobs em massa.
- Não apagar o deployment do motor B (ele é a evidência do incidente).
