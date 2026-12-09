# Missão 3 — retenção e exclusão de dados

| Dado                             | Onde                                  | Retenção                                                            | Base                         |
| -------------------------------- | ------------------------------------- | ------------------------------------------------------------------- | ---------------------------- |
| IP de criação e de último acesso | `account_network`                     | limpo após 180 dias (cron `account-network-retention`, 03:41 UTC)   | segurança/prevenção de abuso |
| Hash de e-mail/IP banido         | `account_bans`                        | IP-only expira em ≤ 30 dias; e-mail até revogação ou prazo definido | prevenção de abuso           |
| Eventos do ciclo de vida         | `account_lifecycle_events`            | sem dados de contato; mantidos para auditoria                       | obrigação de auditoria       |
| Contas excluídas                 | `deleted_accounts`                    | id em hash truncado (12 hex), modo, motivo, data                    | prova de exclusão            |
| Consentimento de marketing       | `marketing_consents` / `_events`      | enquanto a conta existir; apagado na exclusão/anonimização          | consentimento                |
| Outbox de marketing              | `marketing_sync_outbox`               | itens concluídos apagados após 90 dias                              | operação                     |
| Outbox de mudanças do time       | `team_change_outbox`                  | despachados apagados após 30 dias                                   | operação                     |
| Alertas admin                    | tabela de deduplicação de alertas     | chaves de deduplicação apenas                                       | operação                     |
| Ofertas FACEIT                   | `chrome.storage.session` do navegador | 15 min, memória; nunca em disco                                     | pedido do usuário            |

## Exclusão de conta

1. Só contas **inativas** podem ser excluídas permanentemente. O admin pede, e é criado um
   `account_deletion_jobs`.
2. `runAccountDeletionJob` remove os dados da conta e o usuário de auth.
3. Quando a conta tem evidência em ledgers imutáveis (`raw_admission_decisions`,
   `h3e_attempt_authorizations`, `canonical_match_quarantine`), os triggers recusam DELETE. Nesse
   caso a conta é **anonimizada**:
   - o e-mail vira `@deleted.invalid`;
   - perfil, consentimentos e IPs são apagados.
4. O registro em `deleted_accounts` guarda apenas um id em hash truncado.

## Inatividade

- Aviso aos 23 dias sem acesso, desativação aos 30 (e-mails em 5 idiomas).
- A reativação exige o envio de uma demo válida.
- Não se aplica a admins nem a contas com menos de 30 dias.
