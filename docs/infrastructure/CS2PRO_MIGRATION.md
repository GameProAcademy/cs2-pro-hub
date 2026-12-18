# Migração CS2 PRO: Lovable Cloud → Supabase `cs2pro` (estado em 16/12/2026, 01:30 UTC)

> **Status: ENSAIO COMPLETO NO DESTINO REAL. O corte não foi feito**: o app em gamepro.network continua no
> Lovable Cloud. O banco `cs2pro` tem os dados do export de 15/12 14:29 UTC e será recarregado com um export novo,
> pelo mesmo runner, no momento do corte.

## Peças

| Peça                     | Onde                                                                           | Evidência                                                                                                                                      |
| ------------------------ | ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Rota de cópia e hand-off | `src/routes/api/public/storage-transfer-r2.ts`, `src/lib/r2Transfer.server.ts` | PR #651 (`0c734d8f`); migration `20261215230000` aplicada em produção com registro (md5 `8fd35047…`); 10 testes; publicação Lovable `4afcedbc` |
| Runner                   | `ops/cs2pro-migration/` (Railway "GamePro Ops" → `cs2pro-migration`)           | PR #652 (`1bf27f62`); deploy `1afc8438`                                                                                                        |
| Pós-restauração          | `ops/cs2pro-migration/post-restore.sql` (papel `postgres`)                     | executado com aprovação do dono em 16/12 ~00:55 UTC                                                                                            |
| Gateway R2               | Worker `gamepro-r2-gateway`                                                    | tokens de escrita por prefixo (`SCOPED_TOKENS`), gerados dentro do banco do Lovable (só o SHA-256 saiu); etag `0fdd2a47…`                      |

## Resultados

| #   | Verificação                                                              | Resultado                                                                                                                                                                                                                                                                              |
| --- | ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M1  | Export baixado do Storage do Lovable pela URL assinada                   | 24.241.587 bytes, SHA-256 `bd6336c3…3176` (igual ao arquivo enviado pelo dono) — PASS                                                                                                                                                                                                  |
| M2  | Cópia cifrada (age) do export no R2                                      | `migration/lovable-export/20261215T224723Z/` — PASS                                                                                                                                                                                                                                    |
| M3  | Restore no `cs2pro` (`gp_migrator`)                                      | 148 tabelas, 130.987 linhas idênticas tabela a tabela; 318 funções, 83 triggers, 236 policies, 415 índices, 146 tabelas com RLS, 178 FKs — `count_diff: []`, `object_diff: []` — PASS                                                                                                  |
| M4  | Pós-restauração                                                          | 10/10 usuários e identidades; 10 perfis (sem duplicata); 65 FKs para `auth.users` validadas; trigger `on_auth_user_created`; 2 buckets + 5 policies; fila `demo_parse`; 0 objetos do `gp_migrator`, papel sem login nem associações; 0 funções `public` fora do dono `postgres` — PASS |
| M5  | Isolamento entre duas contas de teste (JWT simulado, transação desfeita) | sem sessão: 0 linhas visíveis — mesmo comportamento da produção Lovable; com sessão válida: `full`, cada conta vê exatamente o seu (A: 1 perfil/4 uploads/4 jobs; B: 1/42/40) e 0 da outra; `authenticated` sem acesso a `auth.users` — PASS                                           |
| M6  | Evidências RAW → R2 `cs2pro-raw-evidence`                                | 4.866/4.866 objetos, 628.352.474 bytes = origem; 0 erros; conferido também pela API do R2 (todas com SHA-256, nenhuma `.dem`, nenhuma fora do prefixo) — PASS                                                                                                                          |

## Decisões e limites registrados

- Sessões e refresh tokens do Auth **não** são migrados (o JWT e a chave de sessão do cliente mudam com o projeto):
  todos os usuários entram de novo depois do corte.
- `sandbox_exec` (papel interno do Lovable, 175 GRANTs) não existe no Supabase próprio; os GRANTs são removidos
  no banco descartável antes do restore.
- `DEFAULT PRIVILEGES FOR ROLE postgres` do export não são aplicados (o Supabase já os define; só o próprio
  `postgres` pode alterá-los).
- Demos passadas ficam no Lovable (decisão do dono, 15/12/2026). Avatars e team-media estavam vazios.
- Cron jobs **não** foram criados no `cs2pro`: até o corte, gamepro.network ainda é o app do Lovable, e o cron
  dispararia o pipeline de produção em duplicidade. Eles serão recriados no corte.

## Plano de execução até o corte (registrado em 16/12/2026, 01:50 UTC)

Estado de partida:

- Worker `cs2pro-web` criado na conta Cloudflare do dono (placeholder 503, sem domínio). Os 5 segredos do dono
  (`OPENROUTER_API_KEY`, `FACEIT_CLIENT_SECRET`, `FACEIT_DATA_API_KEY`, `STEAM_WEB_API_KEY`, `SENDER_API_TOKEN`)
  estão lá como `secret_text`: foram cadastrados como Text e convertidos dentro da Cloudflare, sem o valor sair dela.
- Workers Builds já enxerga este repositório (app GitHub da Cloudflare instalado na org): Bun, `vite build`.
  O build usa nitro `cloudflare-module` (`@lovable.dev/vite-tanstack-config` 2.28.0), que gera
  `.output/server/wrangler.json`. `bun install --frozen-lockfile` funciona fora do Lovable (o cache npm do lockfile
  é público, como mostra o CI).
- A URL e a chave pública do Supabase no navegador vêm de `VITE_SUPABASE_URL` / `VITE_SUPABASE_PUBLISHABLE_KEY` no
  build (`vite.config.ts`), com fallback para o projeto do Lovable: o build para o `cs2pro` só precisa das duas
  variáveis de build.

| Fase | Entrega                                                                                                                                                                                    | Prova exigida                                                                                            |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| W1   | Trava de staging em `src/server.ts`: com `STAGING_ACCESS_TOKEN` definido, toda requisição sem o cookie de acesso recebe 404 (a cópia com dados reais nunca fica aberta em `*.workers.dev`) | teste + requisição real sem/ com cookie                                                                  |
| W2   | Workers Builds → `cs2pro-web` (branch de staging), variáveis de build e de runtime (`SUPABASE_URL`, chave de serviço do `cs2pro`, token Hostinger novo, tokens do parser lidos do Railway) | build verde; app abre com a trava; login de conta de teste                                               |
| W3   | Demos no R2: upload multipart pelo Worker com binding R2 (mesma interface do `/upload`), URL de download curta assinada pelo app para o worker, exclusão pelo protocolo G.6 via binding    | upload real de demo de teste; `cleanupExpiredDemos` apagando do R2 com verificação de ausência           |
| W4   | Worker do parser (Railway): download pela URL do app, gravação das evidências RAW no R2 (gateway, token com prefixo); app lê RAW do R2                                                     | parse ponta a ponta de uma demo de teste no `cs2pro`; paridade das métricas com a mesma demo na produção |
| W5   | Instância de staging do worker do parser apontando para o `cs2pro` (dentro do uso incluído do Railway; sem custo novo)                                                                     | job processado de ponta a ponta                                                                          |
| W6   | Testes: CI completo, segurança (RLS, rotas públicas, trava), funcionais (login, cadastro, recuperação, MFA, sessões, upload, processamento, Coach/OpenRouter, FACEIT, Steam, Sender)       | matriz PASS/FAIL com evidência                                                                           |
| W7   | Corte: export novo → runner → `post-restore.sql` → cron/segredo do agendador → trava desligada → domínio `gamepro.network` no Worker → DNS na Hostinger                                    | checklist de rollback; Lovable intacto                                                                   |

Ações que só o dono pode fazer, necessárias antes da W6:

1. Supabase `cs2pro` → Authentication: SMTP (mesmo remetente da Hostinger), Site URL `https://gamepro.network`
   e Redirect URLs (o domínio de produção e o de staging) — o conector não expõe a configuração do Auth.
2. FACEIT e Steam: os redirects registrados são de `gamepro.network`; o login por eles só é testável depois do
   corte, ou com um redirect extra de staging cadastrado pelo dono no portal da FACEIT.

## Registro das fases

### W1 — trava de staging (16/12/2026)

- **Entrega:** PR #654. `src/lib/stagingGate.ts` mais o primeiro passo de `fetch` em `src/server.ts`, antes de
  carregar o servidor do TanStack.
  - Ativação só com `STAGING_GATE`, falha fechada.
  - Header `x-staging-access` ou cookie `__Host-gp_staging`; token nunca em URL; só o SHA-256 no ambiente.
- **Testes:** 16 unitários (12 caminhos × 7 métodos sem prova → 404, provas inválidas, cookie, formulário,
  413, ordem no `server.ts`). Lint e tipos limpos. CI: web/lint/build, parser e contrato verdes; F553 em fila.
- **Estado do Worker `cs2pro-web`:** placeholder 404 com `STAGING_GATE=on` e o hash do token de acesso.
  `workers.dev` desligado. O token fica fora do repositório (`/home/claude/.secrets/staging-access.txt` na
  sessão).
- **Critério para concluir:** requisição real ao staging sem prova → 404 e com prova → app. Pendente até haver
  deploy (W2).
- **INCIDENTE — a trava do PR #654 não rodou no deploy real (16/12/2026).**
  - **Fato:** o build `e3ae70d1` do Workers Builds (commit `3ad42efe`) publicou a versão `ed594fbd` do
    `cs2pro-web` às 04:16:14 UTC, com `workers.dev` ligado.
  - **Fato:** o teste HTTP real (job Railway `staging-gate-check`, 04:18:59–04:19:21 UTC) deu 16 aprovações e 107
    falhas. `/login`, `/admin`, `/upload` e `/api/public/*` responderam 200 sem prova; `/__staging` respondeu o 404
    do app.
  - **Contenção (≈04:21 UTC):** `workers.dev` desligado pela API, sem rotas; variável de build
    `CS2PRO_DEPLOY_TARGET` removida, para o script de deploy recusar novos deploys.
  - **Exposição:** ≈5 min (04:16–04:21 UTC). O analytics do Worker registra 136 requisições, todas entre
    04:18 e 04:19 UTC, isto é, a janela do teste. Nenhuma fora dela.
  - **Dados afetados:** o banco por trás é o `cs2pro` de staging, ainda sem usuários de produção conectados.
    O Lovable de produção não foi tocado.
  - **Causa raiz.**
    - Fato, lido no código: no build nitro, `@lovable.dev/vite-tanstack-config` 2.28.0 usa o preset
      `lovableFetchBundlePreset`. A entrada desse preset é `runtime/fetch-entry.mjs`, que chama
      `useNitroApp().fetch(request)` só com a requisição. As bindings do Worker (`env`), entre elas
      `STAGING_GATE`, não chegam ao app por esse caminho.
    - Fato, observado: com `STAGING_GATE=on` na versão publicada, a trava se comportou como desligada.
    - Hipótese, não verificada: há duas explicações possíveis. Ou `src/server.ts` não fica no caminho da
      requisição, ou fica mas recebe `env` vazio e cai em `off`. Nos dois casos, a trava dentro do app não
      serve.
    - Os 16 testes unitários chamavam `src/server.ts` direto com `env` preenchido, por isso passaram.
  - **Efeito colateral (hipótese, a verificar na W6):** `bindAttestationRuntimeSecrets` (lê as bindings) e
    `withSecurityHeaders` podem não estar valendo nesse build. É preciso testar com requisição real antes do
    corte.
- **Correção (PR "W1 fix"):** a trava passa a ser a entrada mais externa do Worker.
  - `scripts/cloudflare/staging-gate.mjs` é a mesma lógica de `src/lib/stagingGate.ts`, em JS puro. Um teste de
    paridade exige decisão, status e corpo iguais.
  - `staging-gate-entry.mjs` importa o `index.mjs` do nitro e só o chama depois da trava. O deploy copia os dois
    arquivos para `.output/server` e troca o `main`; o deploy recusa se o `main` do nitro não for `index.mjs`.
  - No Worker de staging, trava ausente → 503, nunca o app. Exceção na trava → 503.
  - Com `run_worker_first`, arquivos estáticos também passam pela trava.
  - Autoverificação pós-deploy: 10 caminhos × GET/POST sem prova precisam dar 404 e `/__staging` precisa dar 200
    sem script. Qualquer falha desliga o `workers.dev` pela API e falha o build.
  - Testes: 35 (16 da trava do app, 13 do deploy, 6 da entrada externa e paridade). Sem o token de build, o deploy recusa antes de publicar.
- **Segundo deploy, build `3caa48ae` (commit `2b672950`, PR #656):**
  - Fato: a autoverificação pegou o app aberto (`/login`, `/admin`, `/upload` → 200 sem prova), desligou o
    `workers.dev` pela API e falhou o build. A versão `6c4ae6f3` ficou publicada, sem rota pública.
  - Causa (fato, lida no diff): a troca do `main` em `patchConfig` não entrou no PR #656. A substituição
    automática não achou o texto, que o Prettier tinha quebrado em duas linhas. O teste que exigia o `main` novo
    também não entrou. Os arquivos da trava foram enviados, mas o Worker continuou entrando pelo `index.mjs`.
  - Exposição: só a janela da autoverificação, de cerca de 10 a 20 s.
  - Correção (PR "W1 main"): `main` → `staging-gate-entry.mjs`, recusa de `main` inesperado e testes A, H e J
    exigindo isso. São 36 testes.
- **Terceiro deploy, build `58efd9ec` (commit `497da869`, PR #657).**
  - Fato: o `main` passou a ser `staging-gate-entry.mjs`. A autoverificação encontrou uma única diferença,
    `GET /robots.txt` → 200. O build falhou e o `workers.dev` foi desligado. A versão `7858ea02` ficou publicada.
  - Fato (diagnóstico em 05:32 UTC): a resposta traz os cabeçalhos da própria trava (CSP `default-src 'none'`,
    `no-store`, `X-Frame-Options: DENY`). O corpo é o texto "content signals" do robots.txt gerenciado da
    Cloudflare. O `robots.txt` do app, que começa com `User-agent: Googlebot`, não aparece. `POST`, `PUT`,
    `DELETE` e `OPTIONS` em `/robots.txt` dão 404.
  - Conclusão: a camada da Cloudflare troca o corpo do 404 da trava. Não há conteúdo do app exposto.
  - Ajuste: o teste e a autoverificação aceitam esse caso só com a CSP da trava, o texto de content signal e
    nenhum conteúdo do app. Os testes O e P cobrem isso (38 no total).
- **W1 APROVADA (16/12/2026, 05:35 UTC).** O job Railway `staging-gate-check` rodou contra a versão `7858ea02`
  com `workers.dev` ligado: **pass=107 fail=0**.
  - Sem prova: 19 caminhos (páginas, `/admin`, `/upload`, APIs, server functions, arquivos estáticos, token na
    URL) × GET/POST/PUT/DELETE/OPTIONS, mais HEAD → todos 404.
  - Header e cookie inválidos → 404. Formulário `/__staging`: 200 sem script; token errado → 401.
  - Com prova: `/login` 200, `/` 307, arquivo estático 200, resposta com `noindex`.
  - Cookie com `HttpOnly`, `Secure` e `SameSite=Strict`; com ele, `/upload` → 200.
- **Ajuste depois da aprovação (PR #658): cookie da trava `SameSite=Strict` → `SameSite=Lax`.**
  - Motivo (fato do protocolo): com `Strict`, o navegador não envia o cookie na volta de outro site. Isso
    inclui o link do e-mail de recuperação de senha e de confirmação do Supabase e o retorno do OAuth da
    FACEIT e da Steam. Essas requisições cairiam no 404 da trava e a W6 não teria como passar.
  - `Lax` envia o cookie só em navegação GET de topo; POST, iframe e `fetch` de outro site continuam sem
    cookie. `HttpOnly`, `Secure` e o prefixo `__Host-` continuam.
  - O teste real é repetido depois do deploy, esperando `SameSite=Lax`.
  - **Resultado:** build `f2f2cf1f` publicou a versão `750ba22b`, com a autoverificação `staging_self_check_ok`
    (21/21). O job `staging-gate-check` às 06:05 UTC deu **pass=107 fail=0**, com cookie `SameSite=Lax`.
  - O roteiro do teste fica na variável `CHECK_SCRIPT` do serviço. O token fica em `STAGING_TOKEN` e nunca é
    impresso.
  - Endereço do staging: `https://cs2pro-web.site-f51.workers.dev`. `workers.dev` ligado desde 05:31 UTC.

### W2 — deploy do staging (16/12/2026)

- **Entrega:** PR #655, `scripts/cloudflare/staging-deploy.mjs` (comando de deploy do Workers Builds). Recusa
  deploy sem `CS2PRO_DEPLOY_TARGET=staging` e com bundle apontando para o Supabase do Lovable ou sem o ref de
  staging. Força `STAGING_GATE=on`, `keep_vars` e `run_worker_first`. 9 testes.
- **Ações do dono pedidas:**
  1. Conectar o repositório ao `cs2pro-web` no painel, com os comandos e as 4 variáveis de build; esta
     conexão não pode criar o token de build (403).
  2. Cadastrar o secret `SUPABASE_SERVICE_ROLE_KEY` no Worker.
  3. Incluir o redirect de staging no Auth do `cs2pro`.
- **Resolvido em 16/12 (≈04:10 UTC):** o dono contratou o Workers Paid; `limits.cpu_ms=30000` foi aceito.
- **Histórico — BLOQUEIO DE ARQUITETURA (16/12, 02:10 UTC):** a conta Cloudflare está no plano Free do Workers. A API
  recusou `limits.cpu_ms` com o erro 100328 ("CPU limits are not supported for the Free plan"). No Free, cada
  requisição tem 10 ms de CPU e o script, 3 MB comprimidos. O app (SSR, consultas, SHA-256 de demos de
  centenas de MB) não cabe nisso. Hospedar o app no Workers exige o plano Workers Paid (US$ 5/mês), que
  depende de aprovação do dono. Alternativa: hospedar no Railway (nitro `node-server`), dentro do uso incluído
  do plano Hobby. W3 em diante aguardam essa decisão.
- **Estado em 16/12, 06:10 UTC.**
  - Workers Builds ligado ao `main` (trigger `0af66724…`), com as 4 variáveis de build.
  - Deploy automático com autoverificação. Versão `750ba22b`, `workers.dev` ligado e protegido pela trava (W1).
  - Variáveis de runtime de staging, definidas por mim e sem segredo: `APP_URL`, `PUBLIC_APP_URL`,
    `APP_ALLOWED_ORIGINS`, `FACEIT_OAUTH_REDIRECT_URI` (`/faceit/callback`), `STEAM_OPENID_REALM` e
    `STEAM_OPENID_RETURN_URL` (`/api/public/integrations/steam/callback`). Sem elas, a volta da Steam iria
    para o padrão de produção, `gamepro.network`.
- **Ações do dono (pendentes):**
  1. Supabase `cs2pro` → Authentication → URL Configuration: incluir
     `https://cs2pro-web.site-f51.workers.dev/**` em Redirect URLs. O Site URL só muda no corte (W7).
  2. FACEIT App Studio: incluir o redirect `https://cs2pro-web.site-f51.workers.dev/faceit/callback` e
     informar o `FACEIT_CLIENT_ID` como variável do Worker (o client secret já está cadastrado).
  3. O token de acesso ao staging fica na variável `STAGING_TOKEN` do serviço `staging-gate-check` (Railway
     GamePro Ops). Abra `/__staging` e cole o token; o cookie vale 12 h.
- **Critério para concluir a W2:** login real no staging contra o `cs2pro`. Pendente das ações 1 e 2; será
  medido na W6.

### W2 — validação técnica da autenticação (16/12/2026, 07:20–08:06 UTC)

- **Falha encontrada (auditoria somente leitura, 07:20 UTC).**
  - Fato: as duas contas entravam e recebiam "conta inativa".
  - Fato: o servidor do app lê `SUPABASE_URL` e `SUPABASE_PUBLISHABLE_KEY`
    (`src/integrations/supabase/client.server.ts:36–37`, `auth-middleware.ts:36–37`). O Worker só tinha as
    variáveis `VITE_*`.
  - Fato: `checkSignIn` falhava antes de chegar ao banco. Os edge logs mostram apenas chamadas do navegador e um
    logout cerca de 1 s depois de cada login. `finishSignIn` trata qualquer falha como `blocked`
    (`src/lib/security/postSignIn.ts:20–32`).
  - Os dados das contas estavam iguais aos do Lovable.
- **Correção (aprovada pelo dono, 07:28 UTC).**
  - `SUPABASE_URL` e `SUPABASE_PUBLISHABLE_KEY` adicionadas como texto no `cs2pro-web`. Os 7 secrets não foram
    tocados e nenhum dado foi alterado.
  - Workers Logs na configuração mínima: só console e exceções, `invocation_logs=false`,
    `redact_query_string=true`, sem traces, Logpush ou Tail Worker. Custo esperado $0 (franquia do plano Paid).
- **Evidência pós-correção (logins feitos pelo dono, 07:47 UTC):**

  | Conta                   | Senha aceita (`/token` 200) | Lado servidor executado                                                | `last_login_at`                | Sessão até o logout                            | Hashes                       |
  | ----------------------- | --------------------------- | ---------------------------------------------------------------------- | ------------------------------ | ---------------------------------------------- | ---------------------------- |
  | `teste@gamepro.academy` | 07:47:20                    | `profiles(email,status)`, `account_network_touch`, `account_ban_check` | 07:47:21.9 (antes 15/12 04:17) | 8 s, com chamadas `/auth/v1/user` do dashboard | iguais ao snapshot das 07:29 |
  | `ia@gamepro.academy`    | 07:47:32                    | idem                                                                   | 07:47:33.7 (antes 12/12 02:00) | 22 s, idem                                     | iguais ao snapshot das 07:29 |
  - Hashes de perfil (exceto `last_login_at` e `updated_at`), Auth (e-mail, senha, confirmação, ban,
    metadados) e identities sem mudança.
  - Os logouts têm o padrão de um logout manual entre as duas contas: sessão de vários segundos, com o dashboard
    carregando. Não é o logout automático de 1 s visto antes da correção.

- **Workers Logs.**
  - Fato: config ativa e conferida pela API. 0 eventos do `cs2pro-web` nas 3 h analisadas, porque o caminho de
    sucesso não escreve nada no console; a API de logs responde, com 252 eventos de outro Worker da conta.
  - Fato: a varredura de vazamento (Bearer, JWT, `sb_secret_`, cookies, campo `password`) não encontrou nada.
  - Fato: o PR #660 (`a119baeb`) fez o Workers Logs sobreviver ao deploy, mas o wrangler voltou
    `redact_query_string` para `false`. O valor foi restaurado pela API e o PR #661 fixa o campo.
- **Configuração do Auth do `cs2pro`.**
  - Fato (`GET /auth/v1/settings`, 08:05 UTC): e-mail ligado, cadastro aberto, confirmação de e-mail exigida
    (`mailer_autoconfirm:false`), nenhum provedor externo.
  - Fato: o login funcionou sem token de captcha, então o Turnstile não está ativo no Auth do `cs2pro`. No
    Lovable ele estava ativo. Isso é um gate de segurança para a W6.
  - Sem evidência: Site URL, Redirect URLs e SMTP não aparecem na API pública e não há ferramenta de gestão do
    Auth nesta sessão.
  - O envio real de recuperação de senha para a conta de teste foi bloqueado pelo modo automático desta sessão,
    por enviar e-mail. O teste de recuperação e de confirmação de e-mail precisa ser feito pelo dono, ou
    autorizado explicitamente.
- **Situação da W2:** login, sessão, dados e logs comprovados. Continuam pendentes com evidência: recuperação de
  senha, confirmação de e-mail e SMTP; Site URL e Redirect URLs; Turnstile.

### W3/W5 — objetos no R2 e parser de staging (16/12/2026)

- **Mergeado:** #665 (camada R2 e bindings de staging), #666 (pipeline de demos e evidências no R2, URLs
  assinadas) e #670. O #670 juntou #667–#669 para que nenhum estado intermediário mexesse no fluxo protegido
  `/upload` e traz: gateway v2, mídia, upload fragmentado, URL do parser por ambiente e bridge por hash. Gates 7/7.
- **Deploy do staging:** `3a43b50a`, com autoverificação da trava OK. Buckets: só os `-staging`. Logs: config
  mínima mantida. No teste HTTP real a trava deu 107/0; uma rodada teve um `000` (rede, sem resposta), e a
  repetição deu 107/0.
- **Gateway `gamepro-r2-gateway`:** v2 publicada pela API com o conteúdo exato dos commits (SHA-256 conferido,
  etags `f82c2e1d` e `d959ef48`). Smoke: v1 dá 401 sem token; na v2, sem assinatura 405, forjada 403, PUT em
  demo 405, ambiente desconhecido 404 e `prd` 503, porque ainda não há chave de produção.
- **Parser de staging:** serviço `cs2-demo-parser-staging`, no projeto Railway GamePro Ops, a partir de `main`.
  Memória limitada a 4 GB. Domínio `cs2-demo-parser-staging-production.up.railway.app`. Healthcheck OK. As
  consultas à fila deram 401 até o deploy `3a43b50a` e passaram a funcionar às 11:15:03 UTC.
  - Custo: o Railway projeta US$ 1,49 de uso no período, contra US$ 5 incluídos no Hobby. Estimativa do serviço
    parado: US$ 1,5 a 2,5 por mês, dentro do incluído.
- **Testes automatizados novos:** 67 no total. Camada 7, despacho 5, URLs assinadas 5, contrato app↔gateway 5,
  compat e mídia 4, upload fragmentado 11, URL do parser 3, bridge 3, deploy e entrada atualizados, parser 3.
- **Falta para aprovar a W3 (evidência real):** demos pequena, média e grande enviadas pelo dono na tela de
  staging com a conta de teste. A conferência é: objeto no R2, job processado pelo parser de staging,
  evidências RAW no bucket de staging, leitura pelo app e exclusão em 6 h. O teste depende do dono porque o
  login exige CAPTCHA, a chave de serviço só existe no Worker, e não será criado nenhum desvio.
- **Achados para a W6:**
  - Os 401 da bridge não geraram `worker.auth_failed` em `security_events`. Hipótese: a gravação best-effort
    falha em silêncio no Worker.
  - A sonda do admin mostra "parser indisponível" no staging, porque não há `DEMO_PARSER_TOKEN` no app. É uma
    escolha: o modo durável não precisa do token, e assim nenhum segredo cruza entre sistemas.

## Falta para o corte

1. Demos novas no R2: transporte do upload (sem mudar a interface do `/upload`), download do worker, gravação das
   evidências RAW pelo worker, exclusão pelo protocolo de 6 h; e leitura das evidências RAW pelo app no R2.
2. App no Cloudflare Workers (o build já usa o preset cloudflare do nitro), com os segredos fornecidos pelo dono.
3. Corte: export novo → mesmo runner → pós-restauração → cron → DNS na Hostinger; Lovable intacto para rollback;
   14 dias de monitoramento.

## W6 — auditoria (iniciada em 16/12/2026)

| Item                                                           | Evidência                                                                                                                                                                                                                                                                                                    | Estado                                                                                                                                                                    |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Falhas de autenticação do worker não geravam `security_events` | 401 do parser de staging até 11:15:03 UTC; `cs2pro.security_events` sem `worker.auth_failed`; edge logs 10:30–11:20 UTC: 54 requisições, 0 `record_security_event`. Causa: `void import(...)` em `authenticateDurableWorker` (único `recordSecurityEvent` do servidor sem `await`)                           | **Corrigido e comprovado**: #672 (`ad88d4d6`); o `staging-gate-check` envia credencial errada ao bridge: 401 às 23:38:48 UTC e linha `worker.auth_failed` às 23:38:47 UTC |
| Cabeçalhos de segurança                                        | `src/server.ts` é a entrada do servidor no build nitro; `withSecurityHeaders` aplica em `gamepro.network` / `www.gamepro.network`                                                                                                                                                                            | OK no código; confirmar com HTTP real depois do corte                                                                                                                     |
| Segredos de attestation do parser                              | Worker `cs2pro-web` sem `PARSER_ATTESTATION_*`; `/api/public/parser-attestation` → 503 `ATTESTATION_SERVER_NOT_CONFIGURED` (falha fechada)                                                                                                                                                                   | Pré-requisito W7: valores de produção no Worker de produção (o dono)                                                                                                      |
| **Tarefas agendadas**                                          | Lovable tem 11 em `cron.job` (pipeline por minuto, retenções de notificações/times/contas/eventos de segurança, marketing, campanhas, despacho de mudanças de time); `cs2pro` tinha 0 (a migração não copia `cron.job`). Sem elas não há exclusão de 6 h, reconciliação de uploads abandonados nem retenções | Staging: `cs2-demo-pipeline-staging` criado em 17/12 00:55 UTC (abaixo). **Gate W7**: recriar as 11 no `cs2pro` apontando para a URL de produção                          |
| Segredo do agendador copiado da produção                       | `private.pipeline_scheduler_secret` do `cs2pro` era cópia do Lovable (credencial de produção em staging)                                                                                                                                                                                                     | **Rotacionado** no `cs2pro` em 17/12 00:51 UTC (valor gerado no banco); Lovable inalterado                                                                                |
| "Not found." em staging (20:02 BRT)                            | Cookie da trava (12 h) emitido por volta de 09:16 UTC; teste às 23:03 UTC 107/0                                                                                                                                                                                                                              | Sem falha: reentrar por `/__staging`                                                                                                                                      |

### Agendador de staging (17/12/2026)

- #677: `STAGING_ACCESS_TOKEN_SHA256` aceita até 4 digests separados por vírgula (entrada malformada → 503). Teste real com dois digests: 108/0.
- Token próprio do agendador gerado no banco (`private.staging_gate_scheduler`, só `postgres`); só o SHA-256 foi para o Worker. Revogável sozinho. **Remover no corte.**
- `cron.schedule('cs2-demo-pipeline-staging', '* * * * *', …)`: mesmo comando do Lovable (timeout 60 s), URL de staging + `x-staging-access`.
- Primeiras execuções 00:56/00:57 UTC: HTTP 200; `orphansReconciled: 2` (uploads de 385,6 MB e 178 MB → `UPLOAD_RESERVATION_ABANDONED`, sem job duplicado); limpeza fechando, em lotes, 45 jobs antigos copiados do Lovable com `retain_until` vencido e sem objeto no R2 (`already_absent`; só os campos de exclusão mudam, resultados e RAW intactos); a sincronização FACEIT rodou com as credenciais de staging.
- Bucket `cs2pro-demos-staging`: regra `orphan-demo-backstop-5d` (exclui objetos com mais de 5 dias; a maior retenção do app é 72 h) além de `abort-incomplete-multipart-1d`.

## W3 — testes reais do dono (16/12/2026, 23:27–23:44 UTC)

| Demo                                    | R2                                                                         | Processamento                                           | Causa / correção                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| --------------------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 107 MB                                  | objeto completo (112.183.291 bytes)                                        | `JOB_STALE` após 3 entregas                             | Parser recebia 404 da trava ao gravar a intenção de execução H3E91 (`H3E91_RECORDING_FAILED_404`): o header de staging só ia no `_bridge`. #674                                                                                                                                                                                                                                                                                                                           |
| 204 MB                                  | objeto completo (213.863.447 bytes)                                        | parse OK, conclusão recusada `PARSER_IDENTITY_MISMATCH` | Após #674: 503 `H3E91_EXPECTED_WORKER_BUILD_COMMIT_UNCONFIGURED` → `H3E91_EXPECTED_WORKER_BUILD_COMMIT=cccdacc…` no Worker; depois o parser reportou `dev:unpinned` (ledger H3E91) contra `git:d8d76880…` esperado → staging fixado no próprio build: `PARSER_REVISION`/`PARSER_BUILD_REVISION` = `git:cccdacc…` no Railway e `DEMO_PARSER_EXPECTED_REVISION`/`_BUILD_REVISION` iguais no Worker (17/12 00:47 UTC). **Atualizar os três quando o código do parser mudar** |
| 385,6 MB (404.367.289 bytes, 49 partes) | 27 partes às 23:43; a parte 28 nunca chegou ao R2; nada depois de 23:44:29 | nenhum                                                  | Analytics do R2: em 23:44 só as 20 + 1 partes do upload de 178 MB (23 partes no total). A requisição da parte 28 ficou aberta sem resposta; o uploader não tinha prazo → carregamento infinito sem erro. #675: prazo de 120 s por parte com retry, 45 s × 3 em início/finalização, abort limitado, conclusão idempotente                                                                                                                                                  |
| 178 MB (janela fechada)                 | sem objeto                                                                 | nenhum                                                  | Comportamento correto ("O envio foi interrompido"); upload fechado como abandonado pelo agendador                                                                                                                                                                                                                                                                                                                                                                         |

Cards (#676): "Análise concluída" = `finished_at` (igual a `uploads.processed_at` nos 38 jobs processados), "Enviada" = `uploads.created_at`, "Duração total" = `finished_at − demo_jobs.created_at`. `duration_ms` é só o tempo do parser (95 s de um job de 17 min) e não é usado como total; `queued_at` (reescrito na reentrega) deixou de ser a data do card.

**W3 não aprovada**: falta o reteste real (>350 MB) com processamento completo, RAW no bucket de staging, resultados na tela e exclusão após 6 h.

## W3 — falhas dos testes reais de 17/12/2026 (03:20–03:45 UTC)

| Falha na tela                                                         | Causa comprovada                                                                                                                                                                                                                                                                           | Estado                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Nenhuma demo era apagada (retenção de 6 h nunca aplicada)             | `claim_demo_cleanup_jobs` pegava os 10 jobs vencidos mais antigos (lote do agendador) e só depois aplicava o gate; os 10 mais antigos do `cs2pro` são inelegíveis para sempre (1 `RAW_ADMISSION_INCOMPLETE` + 9 `CANONICAL_PERSISTENCE_INCOMPLETE`) → 0 claims por minuto com 29 elegíveis | **Corrigido** (#678, migração `20261217040000`, aplicada ao `cs2pro`). Provado em transação desfeita (10, 10, 9, 0 = 29 jobs distintos) e ao vivo (03:39/03:40: 10 + 10). Sobram 12 `CANONICAL_PERSISTENCE_INCOMPLETE` da era Lovable, retidos pelo gate. O mesmo defeito existe no banco do Lovable (não alterado)                                                                                                                                                        |
| "Reprocessar com o parser atual" → "Não foi possível iniciar"         | Original do job `8422d4c2` (14/12, era Lovable) não existe no R2; a cópia falhava **depois** da reserva e deixava upload `pending` (03:29:32)                                                                                                                                              | **Corrigido** (#678): checagem do original antes da reserva (`DEMO_SOURCE_UNAVAILABLE`) → card mostra "Enviar o arquivo novamente". O job foi fechado como `already_absent` (03:41:01) e a reserva órfã como abandonada                                                                                                                                                                                                                                                    |
| de_cache 107 MB → "Análise retida para revisão" (`RAW_AUDIT_BLOCKED`) | Manifest RAW no bucket de staging: `PLAYER-COVERAGE` FAIL e `RAW-EVIDENCE-01` FAIL (este depende de `player_ok`, `services/cs2-demo-parser/raw_evidence.py:654–671`); 6 de 8 gates PASS. Mesmo bloqueio no Lovable (job `e138db3b`, 14/12)                                                 | **Não é falha da migração** (paridade com produção). Investigação do inventário de jogadores do parser para esta demo fica como item separado                                                                                                                                                                                                                                                                                                                              |
| teste-faceit-4 204 MB → `PARSER_IDENTITY_MISMATCH`                    | Configuração de revisão (corrigida 00:47)                                                                                                                                                                                                                                                  | Requeue administrativo às 03:42 (`retry_demo_job`, `admin_e2e`, `_allow_permanent=true`) **foi o caminho errado**: o job já tinha um RAW imutável gravado com `dev:unpinned`; o parse novo terminou com `RAW manifest mismatch` (regra D24, `src/lib/pipeline/parserUpgrade.ts`). Sem efeito colateral (demo e RAW preservados). Sem registro em `admin_audit_logs` (exige um administrador real); registrado aqui. Prova correta: novo upload do arquivo (nova tentativa) |

Uploads grandes não podem ser feitos por mim: o Chrome conectado aceita no máximo 3,8 MB por envio, e a pasta Downloads exige o app desktop aberto para conceder acesso.

### Divergência de esquema `cs2pro` × Lovable (17/12/2026, 04:30 UTC)

- **Achado:** a demo de 204 MB processada às 04:22 UTC recebeu `retain_until` de **24 h**. `guard_demo_retention_lifecycle` no `cs2pro` era a versão anterior à v2. A cópia do esquema foi feita antes das migrações de 15/12 `20261215190000_demo_retention_v2_6h` e `20261215230000_r2_storage_transfer`.
- **Comparação por hash** de ~300 funções `public`: idênticas, exceto `guard_demo_retention_lifecycle`, `evaluate_demo_deletion_gate`, `get_demo_cleanup_authority` (v2 ausente) e `r2_transfer_*` (ausentes). `claim_demo_cleanup_jobs` difere de propósito (#678).
- **Aplicadas ao `cs2pro`** exatamente como estão no repositório. Depois disso, os hashes das 3 funções de retenção ficaram iguais aos do Lovable. Job `0b167cb3`: `retain_until` 10:22 UTC (finished_at + 6 h), política `demo-retention-v2`.
- **Paridade conferida depois:**
  - colunas (1825), gatilhos, políticas RLS (236) e índices de `public` têm hash idêntico ao Lovable; nenhuma tabela sem RLS;
  - restrições diferem em 3 tabelas só na impressão de parênteses (versões diferentes do PostgreSQL), sem diferença semântica.
- **Gate W7:** repetir esta comparação imediatamente antes do corte; qualquer migração nova no repositório tem de ser aplicada também ao `cs2pro`.

## W3 — APROVADA em 17/12/2026, 10:46 UTC (verificação da retenção de 6 h)

Critérios conferidos no `cs2pro` e no R2. Cada um foi medido; nenhum foi suposto.

| Job        | Demo                          | Fim do processamento | Retenção até | Tentativa / exclusão / verificação | Motivo              | `.dem` no R2 | RAW (objetos)              | Partida                                                                    |
| ---------- | ----------------------------- | -------------------- | ------------ | ---------------------------------- | ------------------- | ------------ | -------------------------- | -------------------------------------------------------------------------- |
| `0b167cb3` | teste-faceit-4, 213.863.447 B | 04:22:56             | 10:22:56     | 10:23:00 / 10:23:01 / 10:23:01     | `retention_expired` | **ausente**  | 46 (45 chunks + manifesto) | `839a5017`: 10 participantes, 16 rounds, 3.562 eventos, métricas presentes |
| `9c569edf` | dust2, 186.610.897 B          | 04:37:23             | 10:37:23     | 10:38:00 / 10:38:00 / 10:38:00     | `retention_expired` | **ausente**  | 54 (53 + manifesto)        | `24c52d57`: 10 / 16 / 2.975, métricas presentes                            |
| `b94b473d` | teste-faceit-2, 404.367.289 B | 04:40:13             | 10:40:13     | 10:41:02 / 10:41:02 / 10:41:02     | `retention_expired` | **ausente**  | 122 (121 + manifesto)      | `1fc89ca2`: 10 / 30 / 7.053, métricas presentes                            |

Detalhes:

- **Exclusão:** cada `.dem` foi apagado na primeira tentativa (`cleanup_attempt_count = 1`, sem `cleanup_error`), menos de 1 minuto depois de vencer o prazo.
- **RAW preservado:** o `cs2pro-raw-evidence-staging` continua com 301 objetos. Os digests de `caminho:tamanho` dos chunks (`0ac55a04…40d7d3`) e dos manifestos (`c2b46bdf…65b3de`) são **idênticos** à linha de base das 07:05 UTC.
- **`cs2pro-demos-staging` tem 2 objetos.** Os dois são de jobs **terminais com falha**, que ficam retidos 72 h por política:
  - `093fb6c4`, `blocked_raw_audit`, retido até 20/12 03:31;
  - `0c8c977f`, `failed`, retido até 20/12 03:44.

  Nenhum `.dem` órfão.

- **Agendador `cs2-demo-pipeline-staging`:** ativo, a cada minuto; 180 de 180 respostas HTTP 200 nas últimas 3 h, 0 timeouts, última às 10:45:00 UTC.
- **Correção de registro:** antes eu tinha anotado o fim do processamento do job `b94b473d` como 04:35:37. O banco mostra 04:40:13.

## W7 — CORTE EXECUTADO em 17/12/2026 (autorização executiva do dono, 14:29 BRT; lote aprovado às 14:50 e 15:21 BRT)

Estado real depois do corte. O que não tem evidência está marcado como pendente.

| Passo                                       | Resultado                                   | Evidência                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------------------------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Zona `gamepro.network` na Cloudflare (Free) | **PASS**                                    | zona `074834d8…` criada com os 8 registros idênticos aos da Hostinger; nameservers trocados na Hostinger (`cameron`/`evangeline.ns.cloudflare.com`); `active` às 17:47:21 UTC                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Lovable desligado operacionalmente          | **PASS**                                    | os 11 jobs do `cron` do Lovable com `active=false` (reversível); 0 linhas novas no Lovable desde 14:00 UTC                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Delta de dados Lovable → `cs2pro`           | **PASS**                                    | contagem exata de todas as tabelas `public`/`auth` dos dois bancos; importados 2 `account_reengagement_sends`, 4 `account_email_links`, 2 `email_delivery_logs`, 8 `faceit_sync_jobs`; os 68 `demo_jobs` alterados no Lovable depois do export têm digest analítico idêntico (`6e2e8076…`); senhas e e-mails dos 3 usuários alterados idênticos (md5)                                                                                                                                                                                                                                                                                |
| Buckets R2 de produção                      | **PASS**                                    | `cs2pro-demos` e `cs2pro-media` privados, sem URL pública, mesmo ciclo de vida do staging; evidências em `cs2pro-raw-evidence` (4.866 objetos conferidos)                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Worker `cs2pro-web` como produção           | **PASS**                                    | `STAGING_GATE`/`STAGING_ACCESS_TOKEN_SHA256` removidos; `workers.dev` desligado; URLs, origens, FACEIT, Steam e Turnstile em `gamepro.network`; chave `prd` de URL assinada gerada dentro da Cloudflare e gravada no Worker e no gateway (`SIGNING_KEY_PRD`)                                                                                                                                                                                                                                                                                                                                                                         |
| Deploy de produção                          | **PASS**                                    | PR #690; build `7394a703` publicou e ligou `gamepro.network` e `www`; a autoverificação reprovou por falso negativo (`GET / -> 307`) e o **rollback automático funcionou**; a versão de produção `64ad9512` foi ativada e a verificação corrigida (PR #691)                                                                                                                                                                                                                                                                                                                                                                          |
| Domínio servindo a plataforma nova          | **PASS**                                    | `/` → 307 para `/login`; `/login` e `/upload` 200 (app novo); `POST /api/public/pipeline-cron` sem auth → 401                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Auth do `cs2pro`                            | **PASS**                                    | Site URL `https://gamepro.network`; Redirect URLs só `https://gamepro.network/**` e `https://www.gamepro.network/**`; SMTP Hostinger (`support@gamepro.academy`) e captcha Turnstile já ativos                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Turnstile                                   | **PASS**                                    | widget do ambiente novo (`0x4AAAAAAGyR…`, "CS2 PRO (cs2pro)") vale para `gamepro.network` e `www`; o secret dele é o do Worker e do Auth                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Parser de produção                          | **PASS**                                    | o serviço provado na W3 (Railway GamePro Ops, código `cccdacc`) foi promovido: bridge `https://gamepro.network/api/public/pipeline-worker`, worker `railway-parser-prd`; presença registrada no banco às 18:22:30; o parser antigo do Lovable perdeu a bridge e os `worker.auth_failed` pararam (0/min às 18:25)                                                                                                                                                                                                                                                                                                                     |
| 11 tarefas de produção                      | **PASS (instalação e primeiras execuções)** | tarefas do staging e `private.staging_gate_scheduler` removidos; `ops/cs2pro-cron/production.sql` aplicado (jobids 9–19); `cs2-demo-pipeline` com HTTP 200 a cada minuto; `team-change-dispatch`, `notification-campaigns` e `team-retention` com `succeeded`                                                                                                                                                                                                                                                                                                                                                                        |
| FACEIT (cliente oficial "GamePro Network")  | **PASS**                                    | `FACEIT_CLIENT_ID`/`FACEIT_CLIENT_SECRET` do Worker trocados por copiar e colar no navegador do dono, sem gerar secret novo (versões `94e29f2b` e `bc698ee9`); a URL de autorização usa o client `f37e9f4d…`; a primeira tentativa voltou 401 na troca de token (o secret não tinha chegado à área de transferência) e foi refeita; às 18:32 UTC o login de ponta a ponta passou: `identity_resolved source=guid`, `faceit_login_success kind=existing`, `player_connections` FACEIT `oauth`/`connected` ligado ao usuário, `last_sign_in_at` 18:32:16 e Dashboard carregado. O cliente de staging (`c3b19854…`) deixou de ser usado |

**Staging:** não existe mais. Na organização Supabase Free há 2 projetos ativos (`cs2pro` e Academy) e nenhum lugar para um banco de staging. O Worker de staging virou a produção e nenhum Worker de staging fica com acesso ao banco oficial.

### Chaves de provedores (17/12/2026, 19:44 BRT)

O dono confirmou que `OPENROUTER_API_KEY`, `STEAM_WEB_API_KEY` e `SENDER_API_TOKEN` são as chaves oficiais de produção (responde P5/S13). O Worker `cs2pro-web` já tinha essas mesmas chaves: as impressões digitais de 17/12 19:5x UTC (`9c2a2ec8…`, `c4ae5582…`, `c61f4940…`) são idênticas às da auditoria W6, e a sonda do relatório de credenciais deu 200 (aceita) nos três provedores. Não houve valor a copiar.

As três foram **removidas dos segredos do projeto Lovable** (painel Cloud → Secrets). Pendências: a versão publicada antiga do Lovable (`gameprohub.lovable.app`) só deixa de carregar segredos quando for despublicada ou apagada; as chaves não foram rotacionadas nos provedores, porque são as mesmas em uso na produção. `FACEIT_DATA_API_KEY`, `FACEIT_CLIENT_ID/SECRET` (cliente de staging) e os demais segredos do Lovable continuam lá até decisão do dono.

## W7/W8 — fechamento em 18/12/2026 (até 07:20 UTC)

| Passo                                   | Resultado | Evidência                                                                                                                                                                                                                                                                                                                                                                                                |
| --------------------------------------- | --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Re-pin do parser GamePro Ops (R5.8.35)  | **PASS**  | PRs #703/#704; migration `20261218040000` aplicada (md5 `c97a7e4f…`/`d6299e12…`); deployment Railway `557fe0a4` (build `158c9d6`, semântica `cccdacc`); `parser.gamepro.network` como domínio definitivo                                                                                                                                                                                                 |
| Segredos de attestation novos           | **PASS**  | `PARSER_ATTESTATION_*` novos no Worker e no GitHub; workflow run 50225033442 SUCCESS; `parser_runtime_provenance` `cc45296a…` VERIFIED (5/5 hashes críticos)                                                                                                                                                                                                                                             |
| Parser antigo do Lovable                | **PASS**  | deployment ativo removido no Railway (serviço mantido, reimplantável); URL antiga responde 404                                                                                                                                                                                                                                                                                                           |
| Steam OpenID no ambiente novo           | **PASS**  | dono revinculou a conta real de teste: realm `https://gamepro.network`, callback `received` → `success`, tentativa `consumed`, 0 falhas                                                                                                                                                                                                                                                                  |
| Segredos e publicação do Lovable        | **PASS**  | 26/27 segredos removidos (inventário: `docs/infrastructure/CS2PRO_LOVABLE_SECRETS_INVENTORY.md`, PR #697); restam 3 gerenciados pela plataforma, não usados; `gameprohub.lovable.app` despublicado; `gamepro.network` e `www` retirados da lista de domínios do Lovable; banco antigo intacto como backup ("Pause Cloud resources" não marcado)                                                          |
| E-mails                                 | **PASS**  | modelos multilíngues com cabeçalho logo + "GAMEPRO.GG" (#701/#702); 26/26 e-mails do app aceitos; redefinição de senha do Supabase Auth recebida em pt-BR pelo dono                                                                                                                                                                                                                                      |
| Demo real depois da troca de build      | **PASS**  | job `aae08743…`: de_mirage, 28 rounds, 10 jogadores, qualidade `complete`, revisão `cccdacc`, primeira tentativa; 83 objetos RAW no R2                                                                                                                                                                                                                                                                   |
| W8 — identidade em duas colunas e cards | **PASS**  | PR #705 (merge `4d307393`, deploy Worker 06:29 UTC, 46 bindings): 5 + 5 jogadores pelo lado do primeiro round; nome do time só quando a demo traz (nenhuma das 30 partidas traz hoje); Match Importer com FACEIT e "Como funciona"; texto Steam novo; card FACEIT único em 3 passos; textos nos 5 idiomas. **Conferência visual das páginas logadas feita e aprovada pelo dono em 18/12/2026 04:20 BRT** |

Pendentes (sem prova ainda): testes finais de produção de cadastro, MFA, notificações, times, logout, exclusão de conta, isolamento entre dois usuários, upload interrompido/retentativa e a retenção de 6 h desta demo nova.
