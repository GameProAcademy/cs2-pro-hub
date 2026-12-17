# CS2 PRO — cliente FACEIT OAuth exclusivo da produção nova (preparação, W7)

> **Nada foi alterado no cliente original `GamePro Network`.** Ele continua servindo o Lovable em
> `gamepro.network` e é o caminho de rollback. Este documento só prepara o cliente novo.

## Estado atual (comprovado)

| Cliente                                | Usado por                                  | Origem da evidência                                                                                                                                   |
| -------------------------------------- | ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GamePro Network` (original, produção) | Lovable em `gamepro.network`               | decisão do dono, 16/12/2026; comentário em `src/lib/faceit/faceit.callback.server.ts:3-4` (`/faceit/callback` registrado no App Studio para produção) |
| `OAuth para o CS2 PRO Staging`         | Worker `cs2pro-web` (staging, workers.dev) | regra do dono: as credenciais FACEIT do Worker são as de staging                                                                                      |

Como o app usa o OAuth (código):

- **Fluxo:** Authorization Code com PKCE `S256` e `response_type=code` (`src/lib/faceit/faceit.oauth.ts:64-73`), escopo `openid profile email` (`:81`).
- **Identidade:** é a **conta FACEIT**. O app usa `guid`, depois `player_id`, `playerId` e `sub`, nesta ordem (`src/lib/faceit/faceit.oauth.ts:86-110`), e não um id por cliente.
- **Variáveis lidas** (`src/lib/faceit/faceit.config.server.ts`):
  - `FACEIT_CLIENT_ID` e `FACEIT_CLIENT_SECRET`;
  - `FACEIT_OAUTH_REDIRECT_URI` (ou `FACEIT_REDIRECT_URI`), que exige HTTPS;
  - `FACEIT_DATA_API_KEY` (ou `FACEIT_API_KEY`), a chave server-side da Data API.
- **Rotas de callback:** `/faceit/callback` (login e vínculo, registrada em produção) e `/api/public/integrations/faceit/callback` (legado).

## Configuração proposta do cliente novo

| Campo no FACEIT Developers (App Studio) | Valor                                                                               |
| --------------------------------------- | ----------------------------------------------------------------------------------- |
| Nome                                    | `CS2 PRO Production (Cloudflare)`                                                   |
| Tipo                                    | Web / confidential (tem client secret, guardado só no Worker)                       |
| Redirect URI                            | `https://gamepro.network/faceit/callback`                                           |
| Escopos                                 | `openid`, `profile`, `email`                                                        |
| Chave da Data API                       | **nova**, exclusiva da produção nova (não reutilizar a do Lovable nem a do staging) |

O cliente original fica intacto, com o mesmo redirect URI. **Hipótese a confirmar no portal:** a FACEIT aceita dois clientes com o mesmo redirect URI. Se não aceitar, a alternativa é registrar `https://gamepro.network/api/public/integrations/faceit/callback`, que já existe no código, e apontar `FACEIT_OAUTH_REDIRECT_URI` para ela, sem mudar o código.

Variáveis do **Worker de produção** (nunca no de staging), cadastradas pelo dono no painel da Cloudflare como _Secret_:

```
FACEIT_CLIENT_ID          (cliente novo)
FACEIT_CLIENT_SECRET      (cliente novo; secret)
FACEIT_OAUTH_REDIRECT_URI https://gamepro.network/faceit/callback
FACEIT_DATA_API_KEY       (chave nova; secret)
```

## Por que um cliente exclusivo

- **Rotação independente.** Trocar o secret do cliente novo não derruba o Lovable, e o rollback para o Lovable continua funcionando sem mexer em nada.
- **Separação de ambientes:** cada ambiente com seu cliente (regra do dono).
- **Auditoria:** os fingerprints (PR #686) distinguem os três conjuntos de credenciais.

## Riscos e o que falta provar

| Item                                                   | Estado                                                     | Como provar                                                                                                                                                                       |
| ------------------------------------------------------ | ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A identidade (`guid`) é a mesma em clientes diferentes | **Hipótese** (o `guid` é o id da conta FACEIT, não do app) | login FACEIT no **staging** com uma conta de teste que já tenha FACEIT vinculado no Lovable; conferir que `player_connections.external_id` bate e que nenhuma conta nova é criada |
| Dois clientes com o mesmo redirect URI                 | Hipótese                                                   | o portal aceita ou recusa ao cadastrar                                                                                                                                            |
| O escopo `email` vem no `userinfo` do cliente novo     | Hipótese                                                   | o mesmo teste, olhando o vínculo criado (o e-mail não é exposto no relatório)                                                                                                     |

## Depende do dono

1. Criar o cliente `CS2 PRO Production (Cloudflare)` no FACEIT Developers com os valores acima, sem tocar no `GamePro Network`.
2. Gerar uma chave da Data API exclusiva para a produção nova.
3. Cadastrar as 4 variáveis no Worker de produção pelo painel da Cloudflare. **Não colar os valores no chat.**
4. Rodar `node scripts/ops/credential-fingerprint.mjs` na própria máquina para cada valor, conferindo o fingerprint com o relatório do Worker (PR #686).
5. Fazer o teste de login FACEIT no staging descrito acima.
