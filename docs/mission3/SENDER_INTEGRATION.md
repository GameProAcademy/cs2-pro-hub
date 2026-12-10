# Missão 3 · F4 — Sender (e-mail marketing)

## Arquitetura

- `src/lib/marketing/provider.ts`:
  - interface neutra `MarketingProvider` com `status`, `groups`, `ensureGroups`, `upsert` e `remove`;
  - versão de consentimento `MARKETING_CONSENT_VERSION = "marketing-v2-2026-12-10"` (v1 = 2026-12-09);
  - títulos dos 5 grupos de idioma (pt-BR, en, es, fr, pt-PT).
- `sender.server.ts`:
  - implementação Sender na API v2 (`api.sender.net/v2`), com `trigger_automation: false`;
  - lê `process.env["SENDER_API_TOKEN"]`; sem o token, `status()` = `not_configured` e nenhuma
    chamada externa é feita.
- Migration `20261209120000_marketing_consent`:
  - `marketing_consents` guarda o estado atual por usuário: versão, idioma e datas de concessão e
    revogação;
  - `marketing_consent_events` é o histórico imutável de concessões e revogações;
  - `marketing_sync_outbox` é a fila idempotente (uma entrada pendente por usuário, coalescida);
  - um trigger de cadastro lê `raw_user_meta_data.marketing_opt_in`, só quando o usuário marcou a
    caixa;
  - a exclusão ou anonimização da conta apaga o consentimento e enfileira a remoção no provedor;
  - crons: `marketing-sync` a cada 10 min, via rota autenticada `/api/public/marketing-sync-cron`,
    e `marketing-sync-retention` diário (itens concluídos são apagados após 90 dias).
- UI:
  - caixa no cadastro "Receber as novidades por e-mail.", **marcada por padrão** desde a v2 (decisão do
    dono em 2026-12-10, ciente do risco LGPD/GDPR; o usuário pode desmarcar e isso nunca impede o
    cadastro). Os Termos de Uso são uma caixa separada, registrada à parte (`terms_acceptances`);
  - `MarketingConsentCard` no perfil: ativar ou revogar, com a data;
  - `MarketingPanel` no admin, em Notificações: status, contagens, "Criar grupos que faltam" e
    "Sincronizar agora".

## Regras cumpridas

- Nenhuma chave foi inventada. Sem o token: `not_configured`, os consentimentos ficam na fila e
  nenhuma sincronização é simulada.
- Só entra no Sender quem consentiu. Um contato fica apenas no grupo do seu idioma e é removido
  dos demais.
- A revogação remove o contato dos grupos no provedor no próximo ciclo.
- Os grupos que faltam são criados só por ação explícita do admin.

## Verificação do token e idempotência (2026-12-10)

- `health()` faz uma leitura (`GET /groups`) antes de o admin mostrar "Sender configurado":
  - 401/403 → `invalid_token` ("O Sender recusou o token…");
  - 5xx ou falha de rede → `unreachable`;
  - 200 → `ok`.
- "Criar grupos que faltam" só cria grupos se a lista atual foi lida com sucesso. Se a leitura falhar,
  nada é criado (evita grupos duplicados). Repetir o clique não cria nada novo.
- Sincronização: 429 e 5xx ficam na fila (retryable); 4xx de validação falham. Remover ou apagar um
  contato que o Sender não conhece conta como sucesso. Com token inválido nada é marcado como enviado.
- Testes: `src/lib/marketing/__tests__/senderHardening.test.ts` e `m3Sender.test.ts` (fetch falso,
  nenhuma chamada real).

## Ativação em produção (2026-12-09, horário de Brasília)

1. O dono criou `SENDER_API_TOKEN` no Lovable Cloud e respondeu "Secret salvo". O token nunca passou
   por esta conversa, pelo repositório ou por logs.
2. O painel ainda mostrava `not_configured`: o segredo só chega ao servidor publicado depois de um novo
   publish. Foi feito o republish do main sem mudança de código (`29ee2083`, deploy `73b240e5`).
3. Leitura: provedor `ok`; os 5 grupos estavam ausentes.
4. Com autorização do dono: "Criar grupos que faltam" criou os 5 grupos
   (CS2 PRO · Português (Brasil) / Português (Portugal) / English / Español / Français).
5. Com autorização do dono: "Sincronizar agora". Resultado: fila 0, falhas 0. No banco,
   `marketing_sync_outbox` tem 3 itens `done` (2 subscribe e 1 unsubscribe, pt-BR), sem erros. Há 1
   contato com consentimento, no grupo pt-BR.
6. Não houve importação em massa, contatos falsos, campanhas nem automações
   (`trigger_automation: false` em todas as chamadas).

## Ativação (ação externa)

1. Criar uma conta Sender, depois um token de API (Settings → API access tokens).
2. Lovable → Cloud → Secrets: criar `SENDER_API_TOKEN`.
3. Admin → Notificações → E-mail marketing: confirmar "Sender configurado" e clicar em "Criar
   grupos que faltam".
4. Aguardar um ciclo de 10 min, ou clicar em "Sincronizar agora", e conferir os contatos no Sender.

## Comparação: Sender × Brevo × Amazon SES (preços consultados em 2026-12-09)

|                    | Sender                                                | Brevo                                                                      | Amazon SES                                                                                                         |
| ------------------ | ----------------------------------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Tipo               | Plataforma de marketing (listas, editor, automações)  | Plataforma de marketing + CRM                                              | Infraestrutura de envio (sem editor/listas de marketing)                                                           |
| Plano grátis       | 2.500 inscritos, 15.000 e-mails/mês, com marca Sender | 300 e-mails/dia, até 100.000 contatos, com marca Brevo                     | sem plano grátis permanente                                                                                        |
| Pago (entrada)     | Standard a partir de ~US$ 10/mês                      | Starter a partir de US$ 9/mês (5.000 e-mails); Standard a partir de US$ 18 | à la carte US$ 0,10 / 1.000 e-mails; plano Essentials US$ 0,16 / 1.000 (padrão para contas novas desde 21/07/2026) |
| Cobrança           | por inscritos                                         | por volume de envio                                                        | por envio                                                                                                          |
| Encaixe no CS2 PRO | bom para newsletters em 5 idiomas sem custo inicial   | bom se o volume diário for baixo; limite de 300/dia trava campanhas        | exigiria construir listas, editor, descadastro e conformidade por conta própria                                    |

Recomendação: manter o Sender (plano grátis cobre a base atual). O `MarketingProvider` permite
trocar por Brevo (API de contatos e listas equivalente) implementando um novo arquivo
`brevo.server.ts`, sem mexer em consentimento, outbox ou UI. SES não é substituto direto: é envio
transacional, sem gestão de audiência.

Fontes: sender.net/pricing; help.brevo.com (planos Brevo); aws.amazon.com/ses/pricing e anúncio
"Amazon SES introduces pricing plans" (21/07/2026).
