# Rollback

| O que                        | Como                                                                                                                  | Perda de dados                      |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| Normalizador                 | `git revert` dos commits `feat(normalizer)` e `feat(hybrid-parser)` e PR normal; republicar o app                     | nenhuma: não grava nada             |
| Router/contrato              | idem; não está ligado a nenhuma rota                                                                                  | nenhuma                             |
| Shadow do navegador (futuro) | kill switch `shadowEnabled=false` → `SHADOW_DISABLED` para todos                                                      | nenhuma: o servidor sempre processa |
| Server Parser                | inalterado; rollback do Railway segue `docs/WORKER_DEPLOYMENT_RUNBOOK.md` (deploy `5808f41e` marcado "can roll back") | —                                   |

Sem migration, sem mudança de variável e sem deploy de parser: o caminho de rollback é só git + publicação do app.
