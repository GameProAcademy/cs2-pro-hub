# CS2 PRO TIMES + TEAM FINDER — Validação final (T17)

Data: 2026-12-08/09 (UTC). Produção: `gamepro.network` (Lovable), `main` após #539. Railway e parser **inalterados** durante toda a missão. Individual Coach, `pro-score-v1`, DNA e `arsenal-v1` **inalterados**.

## 1. Entregas

| Fase                             | PR   | Migration                      | Estado                                         |
| -------------------------------- | ---- | ------------------------------ | ---------------------------------------------- |
| T0 plano                         | #522 | —                              | validado                                       |
| T1 fundação e ativação           | #523 | 20261208100000                 | validado                                       |
| T2 convites                      | #524 | 20261208120000                 | validado                                       |
| T3 interface                     | #526 | —                              | validado                                       |
| T4 perfil público                | #527 | 20261208140000                 | validado                                       |
| T5 Team Finder                   | #529 | 20261208160000                 | validado                                       |
| T6 Player Finder + tryout        | #530 | 20261208180000, 20261208190000 | validado                                       |
| T7 administração e retenção      | #531 | 20261208200000                 | validado (expurgo automático real)             |
| T9 partidas do time              | #532 | 20261208210000                 | validado (0 partidas: nenhum membro com Steam) |
| T10 distribuição G3              | #533 | 20261208220000                 | provado com dados simulados; flag desligada    |
| T8 analytics e MVP               | #534 | 20261208230000                 | validado (estado vazio)                        |
| T11 Tactical Lab ao vivo         | #535 | 20261209000000                 | validado com 2 usuários / 2 navegadores        |
| T12 revisão e playbook           | #536 | 20261209010000                 | validado                                       |
| T13 Team Coach                   | #537 | 20261209020000                 | validado (pt-BR, fr)                           |
| T14 adversários / T15 calendário | #538 | 20261209030000                 | validado                                       |
| T16 acabamento                   | #539 | —                              | validado                                       |

Todas as migrations têm RLS, nenhuma concede escrita direta a `authenticated` nem acesso a `anon`; todas passaram no harness SQL (`scripts/team/sql-harness/`). Todas estão registradas em `supabase_migrations.schema_migrations`.

## 2. Pontos do dono (mensagem de 2026-12-08 14:20)

| Ponto                                                                                | Evidência                                                                                                                                                                                                                                             | Resultado                                                            |
| ------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| 2 — e-mails reais nos 5 idiomas, incl. convite por e-mail                            | Hostinger `accepted` nos 5; o dono confirmou a chegada em br@, en@, es@, fr@, pt@ no idioma certo                                                                                                                                                     | **cumprido**                                                         |
| 3 — tutorial obrigatório e revisitável em /support                                   | 14 tutoriais de área na categoria TIMES em /support (conferido em produção); cada página abre o tutorial na 1ª visita                                                                                                                                 | **cumprido**                                                         |
| 4 — expurgo após 30 dias sem corromper histórico                                     | time `retencao-teste-qa` expurgado pelo job às 19:23 UTC; impressões digitais de `player_dna_snapshots`, `matches`, `match_metrics`, `match_participants` e `player_profiles` idênticas antes/depois                                                  | **cumprido** (mídia: rota 200, mas sem arquivo real na fila)         |
| 5 — G3 com idempotência, posse, métricas e DNA                                       | harness `80_t10_fanout.sql` + `teamT10.test.ts` com partida canônica sintética                                                                                                                                                                        | **cumprido em ambiente de teste**; produção aguarda contas com Steam |
| 6 — prancheta simultânea real, ≥2 usuários, navegadores diferentes                   | zabumba10 (Chrome) + jogador1 (navegador embutido), seq 1–7, presença, cursor, conflito rejeitado                                                                                                                                                     | **cumprido**                                                         |
| 7 — MVP só após distribuição/métricas; sem mudar Score individual; sem score de time | MVP usa métricas oficiais e o CS2 PRO Score individual sem ajuste; nenhum score de time existe em código, banco ou prompt                                                                                                                             | **cumprido**                                                         |
| 8 — coach, IGL e capitão separados                                                   | técnico = `admin_role='coach'` ou `is_coach` (`team_members`, migration 20261208100000); IGL e capitão são entradas independentes de `sport_roles` (`'igl'`, `'captain'`); na tela, zabumba10 aparece como DONO + CAPITÃO e o técnico em slot próprio | **cumprido**                                                         |

## 3. Matriz final 5 idiomas × desktop/mobile

Método:

- Logado como dono (zabumba10, Chrome), com o idioma definido pelo cookie `cs2pro_locale`.
- Cada página foi carregada num iframe da mesma origem, com 1280 px (desktop) e com 375 px (mobile).
- Em cada combinação conferimos:
  - nenhuma chave `team.*` crua na tela;
  - nenhum `**` literal;
  - nenhum texto de erro, `undefined` ou `NaN`;
  - nenhum overflow horizontal;
  - `<html lang>` igual ao idioma pedido;
  - conteúdo carregado (mais de 100 caracteres).

Páginas (14): `/team`, `/teams`, `/team/matches`, `/team/stats`, `/team/lab`, `/team/review`, `/team/coach`, `/team/opponents`, `/team/calendar`, `/team/recruit`, `/team/scout`, `/team/invites`, `/team/settings`, `/support`.

| Idioma | Desktop 1280 | Mobile 375 |
| ------ | ------------ | ---------- |
| pt-BR  | 14/14 ok     | 14/14 ok   |
| en     | 14/14 ok     | 14/14 ok   |
| es     | 14/14 ok     | 14/14 ok   |
| fr     | 14/14 ok     | 14/14 ok   |
| pt-PT  | 14/14 ok     | 14/14 ok   |

**140/140 ok.** Os textos têm tamanho coerente por idioma (ex.: `/team/settings` 2366–2754 caracteres) e as datas usam o formato local (ex.: calendário "Thu, Dec 10, 08:00 PM" em en; "quinta, 10/12, 20:00" em pt-PT).

Também conferido visualmente no mobile:

- barra inferior com Times;
- gaveta com as seções;
- bloco de atalhos para as 12 áreas do time em `/team`.

## 4. Fluxos exercidos em produção nesta etapa

- **Revisão (T12):**
  - sessão aberta;
  - 2 ações criadas;
  - a 3ª ficou bloqueada com aviso ("No máximo 2 ações abertas…");
  - uma foi concluída e passou a aparecer como concluída;
  - a ação aberta aparece em `/team`.
- **Playbook (T12):**
  - prancheta favoritada e duplicada;
  - a cópia tem as 5 formas vivas; a forma apagada (lápide) não foi copiada.
- **Team Coach (T13):**
  - respostas pelo OpenRouter, em pt-BR e fr;
  - usa só dados do time;
  - cita a evidência e marca amostra pequena como hipótese;
  - desde o #539 o markdown é renderizado pelo renderizador seguro do Coach.
- **Adversários (T14):** cadastro feito; relatório vazio porque o time ainda não tem partidas (correto).
- **Calendário (T15):** evento criado e mostrado no fuso e no formato de cada idioma.

## 5. Limitações e pendências (fatos, não hipóteses)

1. **G3 em produção não foi exercido com dados reais.** Nenhuma conta de teste tem Steam vinculado nem demos de time. A flag `TEAM_FANOUT_ENABLED` fica desligada até isso existir.
2. **Mobile com emulação real (navegador embutido, 375×812, UA Android, 5 pontos de toque), como jogador1 (br@, jogador):**
   - `/team` mostra as ações abertas e os atalhos;
   - `/team/opponents` e `/team/calendar` ficam só leitura para jogador (0 campos de formulário);
   - a prancheta entra "Ao vivo" com as ferramentas.
   - **Defeito encontrado e corrigido neste PR:** o modo apresentação (`fixed inset-0`) abria deslocado (x=12, y=234) e passava do fim da tela, porque um ancestral do shell cria um bloco de contenção. Agora o overlay é renderizado num portal em `<body>` e trava a rolagem do fundo.
   - Não houve teste num aparelho físico.
3. **Mídia no expurgo:** a fila e a rota funcionam (200), mas nenhum arquivo real (logo/banner) foi apagado ainda.
4. **Devoluções de e-mail não são rastreadas pelo app.** Exemplo: `450 4.7.1` para teste@gamepro.academy. O app registra só "accepted".
5. **T8 e T12 com dados reais de round:** `round_players` em produção não traz abertura, trade, compra nem sobrevivência. Os componentes dependentes aparecem como indisponíveis e nunca são estimados.
6. **UI de vínculo prancheta ↔ partida** ainda não existe; o RPC `link_team_board` está pronto.
7. **Títulos de aba** seguem a convenção do app: fixos em pt-BR no `head` da rota (igual a `/coach` e `/matches`).

## 6. Regras de segurança mantidas

- Nenhuma senha foi digitada pelo agente; os logins foram feitos pelo dono com cartões de login.
- Nenhuma service role no frontend.
- SteamIDs, e-mails e ids internos não aparecem nas telas de times.
- Os fluxos de upload congelados (`DemoIngestPanel.tsx`, `pipeline/client.ts`) não foram alterados.
- Nenhum force push; todos os merges foram feitos com "Main required gates" verde.
