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
| 3   | `notification-campaigns`    | a cada minuto | `CALL notification_campaign_run(200, 10)`             | entrega campanhas administrativas (só notificação no app: sem e-mail, sem HTTP)                                                                         | não, mas atinge usuários reais                        | **não ativar em staging**                                                                          |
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

## Testes isolados com usuários fictícios (17/12/2026, `cs2pro`)

Script: `ops/cs2pro-cron/isolated-tests.sql`.

- **Como foi isolado:** uma transação no `cs2pro` com 3 usuários fictícios (`cron-test-…@example.invalid`). Termina em `RAISE EXCEPTION`, então nada é gravado. Cada função roda duas vezes, para provar a idempotência.
- **Aprovação:** o dono aprovou cada execução no Supabase.
- **Limpeza comprovada:** consulta só de leitura às 07:00:17 UTC mostrou 0 usuários, times, eventos, linhas de outbox, notificações e mídia fictícios.

| #   | Tarefa                         | Resultado | Evidência (mensagem `CRON_TEST_RESULT`)                                                                                                                                                                |
| --- | ------------------------------ | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 6   | `account_network_retention()`  | **PASS**  | IP de 200 dias apagado, IP de 10 dias mantido; 2ª execução: 0                                                                                                                                          |
| 9   | `marketing_sync_retention()`   | **PASS**  | sobram 2 de 3 linhas: `done` de 10 dias e `pending` de 100 dias; 2ª execução: 0                                                                                                                        |
| 11  | `security_events_retention()`  | **PASS**  | sobra 1 de 2 eventos (10 dias); 2ª execução: 0; `DELETE` direto continua bloqueado pela proteção da tabela                                                                                             |
| 2   | `notification_retention_run()` | **PASS**  | status `OK`; sobra 1 de 3 notificações (a recente); sobram 2 de 3 eventos (o de 120 dias tem menos de 180 dias); 2ª execução: `OK`, 0 apagados; execução registrada em `notification_maintenance_runs` |
| 10  | `team_change_dispatch(200)`    | **PASS**  | 1ª: `{"rows":1,"notices":1}`; o outro membro foi notificado e quem fez a ação não; 2ª: `{"rows":0,"notices":0}`; nada pendente                                                                         |
| 4   | `team_retention_run(50)`       | **PASS**  | time vencido vira `purged` / `Purged team`, sem dono, 0 membros, logo na fila de mídia; time ainda não vencido continua `archived`; 2ª: `{"purged":0}`                                                 |
| 3   | `notification_campaign_run`    | não roda  | é _procedure_ com `COMMIT` interno, o que o PostgreSQL proíbe dentro de uma transação aberta; 0 campanhas vencidas no `cs2pro`                                                                         |

**Execução do script versionado (17/12, ~07:28 UTC, autorizada pelo dono):** o arquivo `ops/cs2pro-cron/isolated-tests.sql` (commit `44ff3fe`, SHA-256 `7685fa5f…21c16`) rodou inteiro de uma vez. Resultado: **T6, T9, T11, T2, T10 e T4: PASS**; T3 não roda dentro de transação (0 campanhas vencidas). A consulta só de leitura às 07:29:00 UTC mostrou 0 usuários, times, eventos, linhas de outbox, notificações, mídia e IPs fictícios.

A 1ª tentativa (06:58 UTC) teve 2 erros **do script de teste**, não das funções:

- T2: duas notificações para o mesmo evento, mas o banco aceita uma só por evento (`notifications_event_id_key`);
- T4: o usuário fictício já estava em outro time ativo, e o banco aceita um só (`team_members_one_active_team_idx`).

As duas regras foram confirmadas como corretas e o script foi corrigido.

### Ainda não testado (falta evidência)

| Tarefa                     | O que falta                                     | Como será testada                                                                                                                                                                                                     |
| -------------------------- | ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 3 `notification-campaigns` | execução real (precisa estar fora de transação) | `CALL` no `cs2pro` com 0 campanhas vencidas, que não altera nada, e verificação da duração e do registro; campanha fictícia só com um segmento de 1 usuário de teste                                                  |
| 1 `cs2-demo-pipeline`      | — (em execução no staging desde 17/12 00:55)    | `net._http_response` e as 3 demos da verificação de 6 h                                                                                                                                                               |
| 5 `team-retention-media`   | rota HTTP no Worker                             | agendar no staging (`staging.sql`) depois das 10:45 e conferir `net._http_response` (200, `ok:true`)                                                                                                                  |
| 7 `account-lifecycle`      | e-mails e exclusão de contas                    | **só com o PR #687 no ar** (allowlist de e-mail no staging), com `reminders_enabled`/`deactivation_enabled` desligados no staging, uma única chamada manual e 0 jobs de exclusão pendentes; nunca agendada em staging |
| 8 `marketing-sync`         | Sender                                          | só com o PR #687 (Sender desligado no staging); a chamada deve devolver `not_configured` sem enviar nada                                                                                                              |
| Concorrência               | duas execuções simultâneas                      | provado por desenho (`FOR UPDATE SKIP LOCKED` em 4/10, `pg_try_advisory_xact_lock` em 2), mas **não executado**                                                                                                       |
| Monitoramento              | alerta em falha                                 | consulta em `cron.job_run_details` e `net._http_response`; o alerta automático depende da W7                                                                                                                          |

### Achado: mídia órfã de times no R2 (média, ainda não corrigido)

`team_retention_run` procura as mídias extras de um time em `storage.objects` (Supabase Storage). No R2, que é o armazenamento oficial, essa tabela fica vazia. O resultado:

- só o `logo_path` e o `banner_path` atuais entram na fila de exclusão;
- logos e banners substituídos cujo `compatRemove` falhou ficam em `team-media/<teamId>/` para sempre.

Correção proposta: a rota `team-retention-cron` também remove o prefixo `team-media/<teamId>/` dos times expurgados, como `compatRemovePrefixR2` já faz para contas.

## Ativação no staging (17/12/2026, 10:55 UTC, depois da W3 aprovada)

`ops/cs2pro-cron/staging.sql` foi aplicado no `cs2pro`. A trava `STAGING_GUARD` passou, porque `private.staging_gate_scheduler` existe. Ficaram 8 tarefas ativas:

| jobid | Tarefa                         | Agenda       | Evidência                                                                                                                                                             |
| ----- | ------------------------------ | ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | `cs2-demo-pipeline-staging`    | `* * * * *`  | já existia; 180/180 HTTP 200 em 3 h, inclusive depois do deploy de 10:51                                                                                              |
| 2     | `notification-retention`       | `17 3 * * *` | testada isolada (PASS); 1ª execução agendada em 18/12 03:17 UTC                                                                                                       |
| 3     | `team-retention`               | `23 * * * *` | testada isolada (PASS)                                                                                                                                                |
| 4     | `team-retention-media-staging` | `29 * * * *` | chamada manual às 10:56: HTTP 200 `{"ok":true,"purged":0,"mediaRemoved":0,"mediaFailed":0,"mediaPrefixRemoved":0,"mediaPrefixFailed":0}`, com os campos novos do #688 |
| 5     | `account-network-retention`    | `41 3 * * *` | testada isolada (PASS)                                                                                                                                                |
| 6     | `marketing-sync-retention`     | `53 4 * * *` | testada isolada (PASS)                                                                                                                                                |
| 7     | `team-change-dispatch`         | `* * * * *`  | `cron.job_run_details`: `succeeded` às 10:55 e 10:56                                                                                                                  |
| 8     | `security-events-retention`    | `53 3 * * *` | testada isolada (PASS)                                                                                                                                                |

Falhas em `cron.job_run_details` na última hora (11:00 UTC): **0**.

### Tarefas que enviam e-mail, falam com o Sender ou excluem contas

- **`marketing-sync` (8): comprovado.** Chamada manual às 10:57 respondeu `{"ok":true,"state":"not_configured"}` com o `SENDER_API_TOKEN` presente no Worker (o fingerprint do token está no relatório do #686). Isso prova que a trava do #687 está ativa no staging. A fila de pendentes continuou em 0.
- **`account-lifecycle` (7): não executada no staging, por decisão técnica.** A rota marca o lembrete como enviado sempre que o resultado não é `failed`, e um e-mail bloqueado pela trava volta como `skipped` (`src/routes/api/public/account-lifecycle-cron.ts`, laço `sendReminder` → `account_reengagement_mark`). Rodar no staging faria avançar o ciclo de lembrete e desativação de **cópias de contas reais**, mesmo sem nenhum e-mail sair. Medido só com leitura:
  - os dois interruptores estão ligados (`reminders = true`, `deactivation = true`);
  - **2 contas** receberiam o lembrete da etapa 1;
  - 0 jobs de exclusão pendentes.

  **Plano de teste:** um ensaio em banco descartável restaurado do backup (o mesmo processo do `db-backup`), com os e-mails trocados por endereços `@example.invalid`, ou na janela de corte com contas de teste. As duas opções ainda dependem de preparação.

- **`notification-campaigns` (3):** só notificação no app; 0 campanhas vencidas. A execução real (`CALL`) fica para a produção, onde a tarefa será recriada.
