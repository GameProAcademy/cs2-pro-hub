# CS2 PRO TIMES — E-mails e notificações (auditoria 2026-12-09)

Todo e-mail vai no idioma **da conta de quem recebe** (`resolveRecipient`), em pt-BR, en, es, fr ou pt-PT. Nenhum template carrega e-mail, SteamID ou id interno de outra pessoa. Todo envio tem chave de idempotência, para que uma nova tentativa nunca entregue o mesmo aviso duas vezes.

## 1. O que existe

| Fluxo                                            | E-mail (5 idiomas)                                | No app                                               | Onde dispara               |
| ------------------------------------------------ | ------------------------------------------------- | ---------------------------------------------------- | -------------------------- |
| Convite para equipe (por e-mail)                 | sim (`renderTeamInviteEmail`)                     | —                                                    | `teamInvites.functions.ts` |
| Convite por ID público                           | —                                                 | sim (`invite_received`)                              | RPC + `notifyTeamUsers`    |
| Candidatura recebida, aceita ou atualizada       | —                                                 | sim (`application_*`)                                | `teamFinder.functions.ts`  |
| Tryout marcado                                   | —                                                 | sim (`tryout_scheduled`)                             | `teamScout.functions.ts`   |
| **Pedido de equipe recebido** (novo)             | sim (`request_received`)                          | sim + aviso para os admins (`request_pending_admin`) | `requestTeamActivation`    |
| Pedido aprovado / rejeitado / alterações pedidas | sim (`request_*`)                                 | sim                                                  | `adminDecideTeamRequest`   |
| Equipe suspensa / reativada                      | sim (`team_*`)                                    | sim                                                  | `adminSetTeamState`        |
| **Equipe dissolvida** (novo)                     | sim (`team_dissolved`, para os membros liberados) | sim                                                  | `archiveTeam`              |
| Vaga aberta (membro saiu)                        | —                                                 | sim (`vacancy_opened`)                               | `teamFinder.functions.ts`  |

Recebimento real já confirmado pelo dono (2026-12-08): convites por e-mail nos 5 idiomas, em br@, en@, es@, fr@ e pt@, cada um no idioma certo. Os disparos não foram repetidos. Os modelos novos (`request_received`, `team_dissolved`) usam o mesmo layout, a mesma resolução de idioma e o mesmo transporte, e passam pelo teste de paridade dos 5 idiomas.

## 2. Bounce: o que o sistema sabe e o que não sabe

O app registra `accepted` quando a Hostinger responde ao envio. **Isso não é prova de entrega**, e nenhum texto do app diz "entregue".

Fatos da especificação oficial (`github.com/hostinger/mail-api`, `openapi.json`):

- `POST /api/v1/mailboxes/{mailboxResourceId}/send` só responde que a mensagem foi enviada e salva em Enviados. Não há status de entrega.
- Não há endpoint de status de entrega, de bounce nem de DSN.
- Os webhooks têm um único evento: `message.received`.
- É possível listar e buscar mensagens de uma pasta: `GET .../folders/{folder}/messages` e `POST .../messages/search`.

O bounce real visto em 2026-12-08 (`450 4.7.1 too many messages`, para teste@gamepro.academy) chegou como mensagem DSN na caixa remetente (support@). `4.x.x` é um erro **temporário** do servidor de destino (limite de volume): o servidor de origem tenta de novo por um tempo, e o e-mail pode chegar mais tarde.

## 3. O que falta para rastrear bounce (infraestrutura, não código do app)

1. Na Hostinger, um webhook `message.received` na caixa remetente, apontando para uma rota nova do app (por exemplo `/api/public/email-dsn`), com segredo próprio.
2. A rota lê a mensagem recebida pela API (`GET .../messages/{id}`) e só considera DSN de verdade (`multipart/report; report-type=delivery-status`). Dela extrai `Final-Recipient`, `Action` e `Status`.
3. Uma tabela de eventos de entrega ligada ao log de envio pelo `Message-ID` original: `failed` permanente para `5.x.x`, `delayed` temporário para `4.x.x`.
4. Opcional: parar de enviar para endereços com `5.x.x` repetido.

Sem os itens 1 a 3, o estado correto é o atual: "aceito pelo provedor", nunca "entregue".
