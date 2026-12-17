# CS2 PRO — inventário das tarefas agendadas (W7)

Fonte: `cron.job` do Lovable (projeto `91478977…`), lido em 17/12/2026 às 04:50 UTC, mais as migrações do
repositório. Todas rodam como `postgres` no banco `postgres`, e todas tiveram 0 falhas nas 24 h anteriores.
Os segredos nunca aparecem nos comandos: são lidos por subconsulta em `private.pipeline_scheduler_secret`,
que é validado pelo app com `verify_pipeline_cron_secret`.

O `cs2pro` tinha **0** tarefas, porque a cópia do esquema não inclui o schema `cron`. Scripts de recriação:
`ops/cs2pro-cron/production.sql` (corte) e `ops/cs2pro-cron/staging.sql` (antes do corte).

| #   | Nome                        | Frequência    | Executa                                               | Efeito / dados                                                                                                                                          | Fora do banco                                         | Em staging                                                                                         |
| --- | --------------------------- | ------------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| 1   | `cs2-demo-pipeline`         | a cada minuto | HTTP `POST /api/public/pipeline-cron` (60 s)          | reconcilia a fila durável, recupera jobs presos, fecha uploads abandonados, **apaga .dem após a retenção (6 h)**, sincronização FACEIT/Steam automática | APIs FACEIT e Steam (leitura); R2 (exclusão de demos) | **ativa** como `cs2-demo-pipeline-staging` (URL de staging + token da trava) desde 17/12 00:55 UTC |
| 2   | `notification-retention`    | 03:17 diário  | `notification_retention_run(5000, 20)`                | apaga notificações vencidas                                                                                                                             | não                                                   | ativar depois da verificação de 6 h                                                                |
| 3   | `notification-campaigns`    | a cada minuto | `CALL notification_campaign_run(200, 10)`             | entrega campanhas administrativas (notificações no app)                                                                                                 | não, mas atinge usuários reais                        | **não ativar em staging**                                                                          |
| 4   | `team-retention`            | hora:23       | `team_retention_run(50)`                              | retenção de dados de times arquivados                                                                                                                   | não                                                   | ativar depois da verificação                                                                       |
| 5   | `team-retention-media`      | hora:29       | HTTP `POST /api/public/team-retention-cron` (30 s)    | apaga mídia de times expurgados (R2 `team-media/`)                                                                                                      | R2                                                    | ativar como `team-retention-media-staging`                                                         |
| 6   | `account-network-retention` | 03:41 diário  | `account_network_retention()`                         | apaga registros de rede de contas vencidos                                                                                                              | não                                                   | ativar depois da verificação                                                                       |
| 7   | `account-lifecycle`         | hora:17       | HTTP `POST /api/public/account-lifecycle-cron` (30 s) | **e-mails de inatividade/reengajamento** e **execução de exclusões de conta**                                                                           | SMTP (e-mail real)                                    | **nunca em staging**                                                                               |
| 8   | `marketing-sync`            | a cada 10 min | HTTP `POST /api/public/marketing-sync-cron` (30 s)    | envia o outbox de consentimentos ao **Sender**                                                                                                          | Sender (lista de marketing real)                      | **nunca em staging**                                                                               |
| 9   | `marketing-sync-retention`  | 04:53 diário  | `marketing_sync_retention()`                          | apaga outbox antigo                                                                                                                                     | não                                                   | ativar depois da verificação                                                                       |
| 10  | `team-change-dispatch`      | a cada minuto | `team_change_dispatch(200)`                           | transforma o outbox de mudanças de time em notificações                                                                                                 | não                                                   | ativar depois da verificação                                                                       |
| 11  | `security-events-retention` | 03:53 diário  | `security_events_retention()`                         | apaga eventos de segurança vencidos                                                                                                                     | não                                                   | ativar depois da verificação                                                                       |

## Riscos e regras

- **Duplicidade no corte:** com as tarefas ativas nos dois bancos, `marketing-sync` enviaria contatos duas vezes ao
  Sender e `account-lifecycle` mandaria e-mails duplicados. O roteiro de corte desativa as 11 no Lovable **antes**
  de rodar `production.sql`. As tarefas HTTP do Lovable que sobrarem chamariam `gamepro.network` com o segredo do
  Lovable, e o app novo as recusaria (o segredo é validado no `cs2pro`).
- **Credenciais externas no Worker de staging:** os bindings incluem `SENDER_API_TOKEN`, `FACEIT_DATA_API_KEY` e
  `STEAM_WEB_API_KEY`. Ainda falta confirmar se são chaves próprias do staging (achado W6). Mesmo assim, as tarefas
  7 e 8 nunca são agendadas em staging.
- **Falha:** as tarefas SQL falham sozinhas (`cron.job_run_details`); as HTTP registram em `net._http_response`.
  O monitoramento deve olhar as duas tabelas.
- **Gate do corte:** depois de `production.sql`, conferir 11 tarefas ativas e a primeira execução de cada uma sem
  erro. Sem a tarefa 1 não há exclusão de 6 h.
