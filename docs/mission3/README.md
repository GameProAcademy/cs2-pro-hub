# Missão 3 — índice

Missão 3 entregou 14 frentes (F1–F14) sobre o CS2 PRO (gamepro.network, Lovable Cloud). Cada frente
tem PR, migration (quando há) e estado final em `PRODUCTION_VALIDATION.md`.

| Frente | Tema                                                                                           | PR         | Migration                           |
| ------ | ---------------------------------------------------------------------------------------------- | ---------- | ----------------------------------- |
| F1     | Coach: abrir na última resposta, card pelo avatar, datas no locale, Assistente Técnico do time | #548, #553 | `20261209080000_team_assistant`     |
| F2     | Ciclo de vida de contas (inativo, exclusão, banimentos, IPs, reativação)                       | #555       | `20261209110000_account_lifecycle`  |
| F3     | Command Center: métricas de times, banner de pendências, alertas por e-mail                    | #554       | `20261209100000_admin_alerts`       |
| F4     | Sender (e-mail marketing): provider neutro, consentimento, sync idempotente                    | #556       | `20261209120000_marketing_consent`  |
| F5     | Importador FACEIT na extensão (1.1.0)                                                          | #557       | —                                   |
| F6     | Onboarding: mesmo nickname, sem "deixar para depois", tela de conclusão                        | #552       | —                                   |
| F7     | /support em grade                                                                              | #549       | —                                   |
| F8     | Política de Privacidade e Termos de Uso                                                        | #549       | —                                   |
| F9     | Toggle do card LFT                                                                             | #550       | —                                   |
| F10    | Calendário do time                                                                             | #551       | —                                   |
| F11    | Notificações de mudanças no time                                                               | #551       | `20261209090000_team_change_outbox` |
| F12    | Seletores de país/idioma                                                                       | #550       | —                                   |
| F13    | Restrições de membros                                                                          | #550       | —                                   |
| F14    | Dashboard do time + explicação do G3                                                           | #551       | —                                   |

Estado final por frente:

- **CONCLUÍDO E VALIDADO EM PRODUÇÃO:** F1, F3, F7, F8, F9, F10, F11, F12, F13, F14.
- **IMPLEMENTADO E TESTADO, AGUARDANDO CONFIGURAÇÃO EXTERNA:**
  - F2: falta um login real para registrar IP;
  - F4: falta o `SENDER_API_TOKEN`.
- **IMPLEMENTADO, AGUARDANDO APROVAÇÃO EXTERNA:** F5 (Chrome Web Store e teste com conta FACEIT
  real).
- **IMPLEMENTADO E TESTADO:** F6 (fluxo de conta nova não executado em produção).

Documentos:

- `AUDIT.md`: o que existia antes de cada frente (arquivos, limites).
- `IMPLEMENTATION.md`: o que mudou, por frente.
- `SECURITY_REVIEW.md`: superfície nova, controles, riscos residuais.
- `DATA_RETENTION_AND_DELETION.md`: dados pessoais novos, prazos, exclusão/anonimização.
- `SENDER_INTEGRATION.md`: integração Sender + comparação Brevo / Amazon SES.
- `FACEIT_IMPORTER.md`: modelo de conformidade do importador FACEIT.
- `TEAM_EXPERIENCE.md`: F9–F14.
- `ONBOARDING.md`: F6.
- `PRODUCTION_VALIDATION.md`: evidência em produção e estado final por frente.
- `KNOWN_LIMITATIONS.md`: limitações comprovadas e pendências externas.

Restrições respeitadas em toda a missão:

- parser, Railway, contratos RAW/CANONICAL, `/upload`, `DemoIngestPanel.tsx` e `pipeline/client.ts` não foram alterados;
- provider, prompts e temperamentos do AI Coach individual não foram alterados;
- Score, DNA e Arsenal não foram alterados;
- nenhum prompt foi enviado ao agente Lovable;
- nenhum reprocessamento de demos históricas.
