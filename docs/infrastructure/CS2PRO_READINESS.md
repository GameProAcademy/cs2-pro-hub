# CS2 PRO — prontidão para o corte, dependências, custos e riscos (atualizado em 17/12/2026, 07:10 UTC)

Legenda:

- **✅ comprovado** (com evidência citada);
- **🟡 preparado** (código, script ou documento pronto, mas não executado ou validado);
- **⛔ bloqueado** (depende do dono ou de outra etapa).

**Nenhuma fase foi declarada concluída sem evidência.** A W3 **não** está aprovada: depende da verificação das 10:45 UTC.

## Checklist de prontidão

| Área      | Item                                                                  | Estado           | Evidência / o que falta                                                                                                           |
| --------- | --------------------------------------------------------------------- | ---------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| W3        | Upload, processamento e RAW de 3 demos reais                          | ✅               | jobs `0b167cb3`, `b94b473d`, `9c569edf` (`CS2PRO_MIGRATION.md`)                                                                   |
| W3        | Exclusão do `.dem` após 6 h, com RAW, partidas e métricas preservados | ⛔               | verificação das 10:45 UTC                                                                                                         |
| Dados     | Toda referência RAW do banco existe no R2 com o tamanho certo         | ✅               | digests iguais em `CS2PRO_RAW_PROTECTION.md` §1                                                                                   |
| Dados     | Nenhuma demo antiga migrada                                           | ✅               | `storage.objects` = 0 no `cs2pro`                                                                                                 |
| Banco     | Paridade de esquema com o Lovable                                     | ✅ (17/12)       | `CS2PRO_W6_W7_AUDIT.md` F6                                                                                                        |
| Banco     | Backup diário com restauração real                                    | ✅               | `db-backup` 17/12 05:05 UTC, 186 tabelas / 138.504 linhas                                                                         |
| Banco     | Plano pago do Supabase                                                | ⛔ dono          | o `cs2pro` está no Free                                                                                                           |
| Segurança | RLS e isolamento entre usuários                                       | ✅               | W6 S7/S8                                                                                                                          |
| Segurança | Eventos de recusa do agendador                                        | 🟡               | PR #683                                                                                                                           |
| Segurança | Monitor do parser por evidência do banco                              | 🟡 + prova       | PR #684, provado em transação desfeita às 06:36 UTC (anon/authenticated negados; status `available`)                              |
| Segurança | Auditoria de chaves externas por fingerprint                          | 🟡               | PR #686; rodar depois do deploy; o lado da produção depende do dono                                                               |
| Segurança | Staging não manda e-mail nem Sender a pessoas reais                   | 🟡               | PR #687 (falha fechada)                                                                                                           |
| Segurança | Proteção contra senhas vazadas                                        | ⛔               | depende do plano pago                                                                                                             |
| Segurança | CSP com `script-src`                                                  | 🟡               | proposta: fase `Report-Only` medida no Worker novo                                                                                |
| Tarefas   | 7 tarefas SQL testadas com usuários fictícios                         | ✅ 6 / 🟡 1      | `CS2PRO_SCHEDULED_TASKS.md`: 6 PASS; `notification_campaign_run` não roda em transação                                            |
| Tarefas   | 4 tarefas HTTP                                                        | 🟡               | pipeline-cron ativa no staging; `team-retention-media` depois das 10:45; `account-lifecycle` e `marketing-sync` só com #687 no ar |
| Tarefas   | Recriação das 11 em produção                                          | 🟡               | `ops/cs2pro-cron/production.sql` (PR #680), com travas contra rodar em staging                                                    |
| Tarefas   | Concorrência e alertas                                                | 🟡               | provado por desenho, não executado; alerta automático pendente                                                                    |
| Storage   | Proteção do RAW                                                       | 🟡 proposta      | `CS2PRO_RAW_PROTECTION.md`; nada ativado                                                                                          |
| Storage   | Mídia órfã de times no R2                                             | 🟡 achado        | `CS2PRO_SCHEDULED_TASKS.md`; correção proposta                                                                                    |
| FACEIT    | Cliente exclusivo da produção nova                                    | ⛔ dono          | `CS2PRO_FACEIT_PRODUCTION.md`; cliente original intacto                                                                           |
| FACEIT    | Identidade igual entre clientes (`guid`)                              | ⛔ teste do dono | login no staging com conta já vinculada                                                                                           |
| Corte     | Roteiro e rollback                                                    | 🟡               | `CS2PRO_CUTOVER.md`; rollback **não ensaiado**                                                                                    |
| Corte     | Worker, buckets e parser de produção                                  | ⛔               | não criados; criar só com aprovação (o parser e o Worker de produção podem ter custo)                                             |
| Pós-corte | 14 dias de monitoramento                                              | ⛔               | depois do corte                                                                                                                   |

## Dependências do dono (ação humana)

| #   | Ação                                                                                                                                                                                   | Por quê                                                                                             | Custo                                                                                                     |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| D1  | Aprovar o plano Pro do Supabase para o banco de produção                                                                                                                               | backup próprio, sem pausa por inatividade, proteção de senha vazada; o Free pausa projetos inativos | ~US$ 25/mês (a confirmar no painel)                                                                       |
| D2  | Calcular localmente os fingerprints das chaves de produção (Sender, FACEIT Data, Steam, OpenRouter) com `scripts/ops/credential-fingerprint.mjs` e comparar com o relatório do staging | provar que staging e produção não compartilham chaves                                               | 0                                                                                                         |
| D3  | Criar o cliente FACEIT de produção e uma chave Data API nova, e cadastrar no Worker de produção                                                                                        | separação de ambientes; cliente original intacto                                                    | 0                                                                                                         |
| D4  | Teste de login FACEIT no staging com conta já vinculada                                                                                                                                | provar a continuidade de identidade                                                                 | 0                                                                                                         |
| D5  | Decidir a proteção do RAW (C/D/F agora; A exige decisão de privacidade; E é pago)                                                                                                      | proteção contra perda acidental                                                                     | 0 (C/D/F)                                                                                                 |
| D6  | Revisar os modelos de e-mail do Auth (cadastro, recuperação) do `cs2pro`                                                                                                               | os e-mails do Supabase Auth saem pelo SMTP do projeto, fora da trava do #687                        | 0                                                                                                         |
| D7  | Definir `STAGING_EMAIL_ALLOWLIST` (sugestão: `@gamepro.academy` e as 2 contas de teste do dono)                                                                                        | sem a lista, o staging não manda nenhum e-mail, nem o de MFA                                        | 0                                                                                                         |
| D8  | Autorização final do corte, janela e aviso aos usuários                                                                                                                                | regra 11                                                                                            | —                                                                                                         |
| D9  | Aprovar a criação do parser e do Worker de produção (Railway/Cloudflare)                                                                                                               | o staging não pode virar produção                                                                   | parser: variável (Railway Hobby; projeção atual US$ 1,86 de uso no período, já dentro dos US$ 5 do plano) |

## Custos atuais (lidos em 17/12/2026)

| Serviço               | Plano         | Custo                                                                       | Fonte                             |
| --------------------- | ------------- | --------------------------------------------------------------------------- | --------------------------------- |
| Cloudflare Workers    | Paid          | US$ 5/mês                                                                   | decisão do dono, 16/12            |
| Cloudflare R2         | pay-as-you-go | US$ 0 (≈ 2,25 GB de 10 GB grátis; operações muito abaixo dos limites)       | API `usage` por bucket, 06:40 UTC |
| Railway (GamePro CS2) | Hobby         | US$ 5/mês; uso de US$ 0,25 até agora, projeção de US$ 1,86, dentro do plano | `get-bill` 07:05 UTC              |
| Supabase `cs2pro`     | Free          | US$ 0                                                                       | `get_project` / W6                |
| Neon (Core)           | —             | não medido nesta etapa                                                      | —                                 |

**Custos adicionais propostos, nenhum ativado:**

- Supabase Pro: ~US$ 25/mês (D1);
- proteção do RAW pelas opções C/D/F: US$ 0 dentro do plano grátis;
- parser e Worker de produção (D9): a medir antes de aprovar.

## Riscos remanescentes

1. **Banco de produção no plano Free** (pausa e sem backup próprio). Mitigação parcial: backup diário com restauração provada.
2. **Chaves externas possivelmente compartilhadas** entre staging e produção. Só se prova com o D2.
3. **Supabase Auth do staging** pode mandar e-mails (recuperação de senha) para endereços reais copiados, porque fica fora da trava do #687. O risco é baixo porque o staging fica atrás da trava de acesso. Mitigação proposta: SMTP do staging sem credencial, ou com destino de teste.
4. **RAW sem proteção contra exclusão** até a decisão D5.
5. **Rollback não ensaiado**: o roteiro existe e o ensaio está pendente.
6. **Concorrência das tarefas** provada por desenho, não por execução.
7. **Mídia órfã de times no R2:** o achado está registrado e a correção ainda não foi feita.
