# CS2 PRO TIMES + TEAM FINDER — Plano de implementação (v2)

- Versão 2, de 2026-12-08. Substitui o `archive/TEAM_FEATURE_PLAN_v1.md`.
- Missão: "MISSÃO MESTRA — CS2 PRO TIMES + TEAM FINDER", enviada pelo dono em 2026-12-08.
- Autorizações concedidas pelo dono na missão, sem necessidade de nova consulta:
  - G1 (migrations aditivas);
  - G2 (e-mails transacionais nos 5 idiomas);
  - G3 (distribuição de 1 demo para os 5 perfis, com mudança na projeção e sem alterar o parser);
  - G4 (contas de teste);
  - G5 (≥ 3 reconhecidos, 1 time por usuário, 30 dias de retenção, 6º ícone no celular);
  - prancheta em tempo real no MVP;
  - GitHub, produção, Lovable Cloud e Chrome;
  - Railway só se for indispensável.
- Governança de dados: `TEAM_DATA_GOVERNANCE.md`. Andamento: `TEAM_CHECKPOINT.md`.

Convenção de evidência:

- **[FATO]** = verificado no código ou no banco em 2026-12-08, na `main` `2ab0132b`.
- **[HIPÓTESE]** = verificar antes de usar.
- **[DECISÃO]** = escolha de produto ou técnica deste plano.

---

## 1. Reauditoria (T0) — o que mudou desde a v1

| Item                   | Estado em 2026-12-08                                                                                                                                                                                                                                                                                            |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `main`                 | `2ab0132b` (merge do #521), igual à base da v1 **[FATO]**                                                                                                                                                                                                                                                       |
| PRs abertos            | só PRs antigos de outras fases (#7–#403); nenhum toca em Times **[FATO]**                                                                                                                                                                                                                                       |
| Última migration       | `20261207170000_m2_public_id_six_chars.sql` **[FATO]**                                                                                                                                                                                                                                                          |
| Usuários               | 10 em `auth.users` (as contas de teste já existem); papéis: `player`=9, `admin_master`=1; idiomas salvos: `pt-BR`=9, `en`=1 **[FATO]**                                                                                                                                                                          |
| Realtime               | publicação `supabase_realtime` existe, **sem nenhuma tabela** **[FATO]**. Broadcast e Presence não dependem da publicação, mas a disponibilidade no Lovable Cloud precisa de teste real no navegador antes do T11 **[HIPÓTESE]**                                                                                |
| Storage                | buckets privados: `avatars`, `demos`, `cs2-raw-evidence`, `r5-forensic-staging` **[FATO]**. Não há bucket para logo/banner de time                                                                                                                                                                              |
| Tutoriais              | motor declarativo `src/lib/academy/registry.ts` (`AcademyProvider` + `TutorialOverlay`), progresso em `guided_tour_progress(user_id, tutorial_id, version, step, completed_at)` com RLS por dono **[FATO]**. Só existe `requiredForActivation`; não há trava de "primeiro uso de uma área"                      |
| Admin                  | rotas em `src/routes/_authenticated/admin/*` (users, support, notifications, audit…); `public.is_admin_master(uuid)` existe **[FATO]**                                                                                                                                                                          |
| E-mail                 | `resolveRecipient(userId)` resolve endereço e **idioma do usuário** (`profiles.locale` → país → pt-BR); `sendTransactionalEmail` com `idempotencyKey` e índice único em `email_delivery_logs` **[FATO]** (`src/lib/email/email.events.server.ts`)                                                               |
| AI Coach               | `src/lib/coach/*` (`coachContext.ts` `COACH_VERSION="ai-coach-v4"`, `coachProvider.server.ts`) **[FATO]**. O Team Coach será um módulo separado                                                                                                                                                                 |
| Partidas de um jogador | `loadPlayerOverview` monta a lista a partir de `match_metrics` por `player_id` e depois lê `matches` (RLS `owns_canonical_match`) **[FATO]** (`src/lib/playerData.functions.ts:150-190`). Isto corrige a [HIPÓTESE] da v1: a lista **não** depende de `demo_jobs`                                               |
| Projeção               | `jobs.server.ts:1095-1145`:<br>• `computeMetrics(match, participantKey)`;<br>• `extractFeatures`;<br>• `persistDemoProjection` (RPC `persist_demo_projection`, que **só checa o job se `_job_id` não for nulo** e não grava `internal_player_id`);<br>• `refreshPlayerDnaSnapshot` (best-effort).<br>**[FATO]** |
| Acesso às partidas     | `owns_canonical_match` = dono de `matches.player_id` **ou** `match_participants.internal_player_id` próprio **ou** `demo_jobs` próprio **[FATO]**                                                                                                                                                               |

Todo o restante da seção 1 da v1 (fatos canônicos com os 10 jogadores, perfil público, ID de 6 caracteres, `player_profiles.team` em texto livre, desenho tático do VGL 7.0, radar de 10 mapas) continua válido **[FATO]**.

---

## 2. Referências pesquisadas

- **FACEIT League Team Finder** (artigo de suporte):
  - posts "Looking For Player" com requisitos, disponibilidade, funções, faixa de nível, descrição e instruções de candidatura;
  - filtros por região, divisão, idioma e função;
  - candidatura com texto e função escolhida;
  - o capitão aceita ou recusa.
- **Imagens do dono (FACEIT Team Finder)**, descritas aqui em vez de anexadas porque mostram dados de terceiros:
  - abas Encontrar equipas / Encontrar jogadores / Minha candidatura / Criar equipe;
  - filtros de região, nível, idioma, função e faixa de nível;
  - card de equipe com 5 vagas de titular, substitutos e técnico;
  - chips de função (IGL, AWP, ENTRY, LURK, SUPP, RIFLE, ÂNCORA, SUB, COACH);
  - dias de treino (S T Q Q S S D) e turnos (manhã, tarde, noite, madrugada);
  - painel "Defina-se como LFT";
  - candidatura com "instruções definidas pelo capitão" e texto livre;
  - estado vazio "Ainda não há candidaturas" com CTAs.
- **CS2.TEAM:**
  - Team Finder e Player Finder;
  - filtros de região, rating, nível FACEIT, país, idioma e funções;
  - cards de jogador (avatar, rating, nível, funções) e de time (nome, TAG, banner, membros);
  - páginas `/[team-slug]`;
  - selo "Verified team".
- **Teamwise:**
  - agenda semanal;
  - partidas com demos;
  - permissões por função;
  - playbook construído a partir de rounds reais com plano B;
  - estatísticas do time a partir das próprias demos;
  - recrutamento (anúncio, candidaturas, jogadores observados);
  - Team Finder público navegável sem conta (postar, candidatar e contatar exigem login).
- **Seek Team:** busca de jogadores por função, nível, plataforma e região; "gaming CV".
- **r/RecruitCS:** **não consultado** (o site bloqueou o acesso desta sessão).
- Pesquisa da v1 (revisão em time, prancheta com contexto, multi-andar, replay → estratégia): mantida, ver `archive/TEAM_FEATURE_PLAN_v1.md` §2.

**Regra:** inspiração de fluxo e organização, **sem** copiar identidade visual nem assets. Tudo com o design system VGLX.

---

## 3. Ciclo de vida da função e do time

```
[usuário] → team_feature_requests: pending ─► approved ─► (criação) teams: active
                                       └─► rejected (pode consultar e reenviar)
                                       └─► changes_requested (corrige e reenvia)
teams: active ⇄ suspended (admin master) ; active → archived (dissolvido pelo dono; 30 dias) → purge
```

- A solicitação (§4 da missão) e a aprovação (admin master) são separadas da criação.
- A aprovação cria uma **autorização de criação** para aquele usuário. A criação e a configuração viram o time `active` com ele como `owner`.
- A suspensão:
  - bloqueia publicação, recrutamento, convites, envio de demos e edição;
  - mantém leitura para os membros;
  - **não apaga** partidas, métricas, estratégias nem revisões.
- **[DECISÃO]** Usuário com solicitação `pending` não abre uma segunda.

## 4. Estrutura do time

- **Titulares:** até 5 (`roster_type='starter'`). **[DECISÃO]** Até 2 reservas (`'substitute'`), por causa de "vagas para titular, reserva ou substituto" (§7.1 da missão) e do card do FACEIT.
- **Técnico:** opcional, com `coach_mode` em uma de duas formas:
  - `dedicated`: 6º membro, `role='coach'`, sem vaga de jogador;
  - `player`: um titular com `is_coach=true`.
- **Papéis administrativos:** `owner` | `coach` | `player`. **Funções esportivas:** `sport_roles text[]` entre `igl, captain, awp, entry, support, lurker, anchor, rifle`. IGL ≠ técnico; capitão ≠ IGL.
- **Permissões delegáveis** (jsonb por membro, só o owner altera): `invite`, `upload_demo`, `edit_board`, `manage_reviews`, `manage_applications`, `publish_listing`.
- **Exclusivo do owner:** nome oficial, dissolver, transferir propriedade, configurações centrais e publicação do perfil público.
- **1 time ativo por usuário**, garantido por índice único parcial.
- **Partida do time:** ≥ 3 membros **titulares ou reservas** reconhecidos no mesmo time da partida, por SteamID64 verificado. 5 reconhecidos dão o selo "Line-up completa".

## 5. Perfil público do time

- **Slug:** gerado do nome (NFKD, sem acentos, `[a-z0-9-]`, 3–40 caracteres, hífens colapsados, palavras reservadas bloqueadas). Colisão recebe sufixo `-2`, `-3`… O slug é **imutável** depois da criação; renomear não muda o slug. Unicidade garantida no banco.
- **Rota pública:** `/t/$slug`. Leitura por server function (cliente admin no servidor, saída em lista branca, igual a `/p/$publicId`).
- **Publicação:** o owner liga e desliga. Desligado, ou time suspenso, devolve "time não encontrado", sem diferenciar (anti-enumeração).
- **Conteúdo:**
  - nome, TAG, logo, banner, país/região, idiomas, descrição, história e objetivos;
  - elenco com funções e técnico;
  - estatísticas coletivas (`cs2.team-analytics.v1`), mapas, CT/TR;
  - partidas públicas com MVP;
  - conquistas com evidência (só as registradas, nada inventado);
  - vagas abertas;
  - contato oficial.
- **Jogadores no perfil público:** cada membro aparece com nick e avatar **somente se** o perfil público individual dele estiver ligado **e** a opção "mostrar minha associação" estiver ligada. Caso contrário, aparece "Jogador" (sem nome nem avatar) com a função esportiva.
- **CS2 PRO Score coletivo:** **não existe definição validada** **[FATO]**, então o campo **não é exibido**. Não criamos um score de time no MVP.
- **Contato oficial:**
  - campos: e-mail, site, Instagram, X, YouTube, Twitch, Discord, outros;
  - validação por formato e domínio esperado;
  - URLs só `https://`;
  - o e-mail de contato é do time, **nunca** de um membro.
- **Comparação pública:** `/teams/compare?teams=a,b[,c,d]` com até 4 times publicados.
  - Mesmo período (padrão: últimos 90 dias) e mesmo contrato.
  - Sempre mostra partidas e rounds.
  - Métrica com amostra abaixo do mínimo aparece como `INSUFFICIENT_SAMPLE` e não entra no destaque "melhor/pior".

## 6. Team Finder ("Buscar Times") e Player Finder

### 6.1 Perfil LFT do jogador (`team_player_preferences`)

- **Pré-requisitos:** perfil CS2 PRO ativo, perfil público individual ligado e opt-in explícito.
- **Status:** `looking` | `open_to_offers` | `unavailable` | `tryout` | `in_team`. O status `in_team` é automático ao entrar em um time.
- **Campos:** título, apresentação, funções (principal e secundárias), mapas preferidos, idiomas, país/região, dias e turnos de treino, objetivo, experiência em campeonatos, disponível para titular ou reserva.
- O toggle LFT também aparece no `/profile`, no painel lateral do Finder e no estado vazio de "Minhas candidaturas".

### 6.2 Anúncios de vaga (`team_recruitment_listings`)

- Uma listagem ativa por time, com:
  - funções procuradas;
  - quantidade de vagas (titular, reserva, técnico);
  - faixa de nível (bandas do CS2 PRO Score já existentes);
  - idioma;
  - disponibilidade;
  - requisitos;
  - **instruções de candidatura**.
- **Regras automáticas** (transacionais, no banco):
  - 5 titulares → `recruiting=false`, anúncio oculto e candidatura desabilitada;
  - abriu vaga → notifica o owner com "reabrir recrutamento?", **sem reabrir sozinho**.
- Time completo continua no diretório, em modo somente leitura.

### 6.3 Busca de equipes

- **Filtros:** região, país, idioma, faixa de nível, funções procuradas, mapas, dias e turnos, objetivo, tipo (casual / competitivo / semiprofissional), tipo de vaga, com ou sem técnico.
- **Card:** logo, nome, país, faixa de nível, membros (5 slots, reservas, técnico), vagas, funções procuradas (chips), idioma, dias de treino, resumo, link do perfil e botão "Candidatar-se" (só se elegível).

### 6.4 Candidaturas (`team_applications`)

- **Formulário:** função, apresentação, experiência, disponibilidade, mapas, objetivos, informações adicionais.
- **Status:** `sent → viewed → in_review → tryout_invited → accepted | rejected | cancelled | expired` (expira em 15 dias, como no FACEIT).
- O candidato acompanha em "Minhas candidaturas". O owner e quem tem `manage_applications` avaliam.
- "Aceitar" cria um convite de entrada; a entrada respeita os limites e o consentimento (§9).
- **Visitante sem conta:** vê o perfil público e as vagas; ao clicar em "Candidatar-se", vê "Crie seu perfil CS2 PRO" e os canais de contato públicos do time.

### 6.5 Player Finder (dentro da área do Time, aba Recrutamento)

- **Lista:** jogadores com LFT `looking` ou `open_to_offers`.
- **Filtros:** faixa do CS2 PRO Score, métricas oficiais (ADR, KAST, rating), funções, mapas, idioma, região, dias e turnos, objetivo, experiência, titular ou reserva.
- **Ações** (owner e `manage_applications`):
  - favoritar (`team_candidate_favorites`);
  - comparar até 4;
  - abrir o perfil público;
  - convidar;
  - convidar para tryout.

### 6.6 Compatibilidade — `cs2.team-candidate-fit.v1` [DECISÃO]

Pontuação **separada** do CS2 PRO Score, de 0 a 100, explicável. Cada critério mostra ✓, ~ ou ✗ e o motivo.

| Critério         | Peso | Regra                                              |
| ---------------- | ---- | -------------------------------------------------- |
| Função procurada | 35   | função principal = procurada (35); secundária (20) |
| Faixa de nível   | 20   | dentro da faixa (20); ±1 banda (10)                |
| Disponibilidade  | 20   | proporção de turnos sobrepostos × 20               |
| Idioma           | 15   | qualquer idioma em comum                           |
| Mapas            | 10   | sobreposição com o pool do time ÷ pool             |

Regras do cálculo:

- Critério sem dado **não pontua e é mostrado como "não informado"**; nunca vira zero disfarçado.
- Sempre aparece "Recomendado porque: …", em linguagem de fato ("joga AWP, função procurada"), nunca de inferência ("é um bom AWP").
- Não altera nem pondera o CS2 PRO Score.

### 6.7 Tryouts (`team_tryouts`)

- **Campos:** período, função avaliada, observações, resultado (`pending/approved/rejected`).
- **Não** altera a escalação. Aprovar gera um convite de entrada, que o jogador aceita.

## 7. Associação no perfil individual

- `/profile` ganha um card "Meu time", com:
  - time e papel;
  - toggle "mostrar no perfil público";
  - atalho para a área;
  - sair (com a regra do owner: transferir antes);
  - detalhes da associação.
- Nome do time no `ProfileHero`, nos cards e no perfil público individual: **lido de `team_members`/`teams`**. `player_profiles.team` (texto livre) **não** é escrito pela função. Enquanto houver associação, o campo livre fica oculto no formulário e não aparece nos perfis.
- Ocultar a associação publicamente **não** remove o jogador do time.

## 8. Administração — "Gestão de Times" (`/admin/teams`)

- Só `is_admin_master` executa ações, verificado **no servidor** em cada RPC. Os botões ocultos no front são só cosméticos.
- **Abas:**
  - **Solicitações:** solicitante, perfil, data, nome pretendido, descrição, status, histórico. Ações: aprovar, rejeitar (motivo), pedir correção.
  - **Times:** nome, slug, owner, membros, técnico, status, público sim/não, vagas, criado, última atividade, partidas do time, situação; com filtros e busca.
  - **Ações por time:** suspender (motivo), reativar, bloquear publicação, desligar recrutamento, histórico.
- **Auditoria:** toda ação gera uma linha em `team_admin_events` (ator, ação, motivo, antes/depois).
- **E-mails** no idioma de cada destinatário (`resolveRecipient`):
  - aprovado ou rejeitado → solicitante (e membros já vinculados, se houver);
  - suspenso ou reativado → owner, jogadores e técnico.

## 9. Convites e entrada

Base da v1, §5.2/5.3, mantida:

- **ID público de 6 caracteres:** lookup mínimo com limite de taxa.
- **E-mail:** token de 32 bytes, guardado só o hash, expira em 7 dias, uso único, resposta igual exista ou não a conta, 10 convites por dia por time.
- **WhatsApp:** link `wa.me` com o mesmo token.
- **Aceite:** consentimento explícito do que será compartilhado. A transação checa limites, time ativo, 1 time por usuário e expiração.

Toda entrada, saída, remoção, mudança de papel ou de função grava em `team_roster_history` (§10.5).

## 10. Estatísticas do time

Contrato **`cs2.team-analytics.v1`** (doc: `TEAM_ANALYTICS_CONTRACT.md`, criado no T8):

- módulo puro `src/lib/team/teamAnalytics.ts` + testes;
- entradas: `match_participants`, `match_rounds`, `round_players`, `round_events`, `match_metrics` (oficiais) e trajetórias;
- **não** recalcula nenhuma métrica individual; métricas individuais vêm de `match_metrics`, do DNA, do `pro-score-v1` e do `arsenal-v1`.

### 10.1 Partidas do time — read model

- `team_matches(team_id, match_id, match_team_label, recognized_count, full_lineup, lineup_version, detected_at)`.
- `team_match_players(team_match_id, member_id, participant_key)`.
- A detecção roda no servidor:
  - ao processar uma demo do time;
  - sob demanda para partidas já existentes de membros.

  Ela cruza o `steam_id64` dos participantes com os SteamID verificados dos membros **ativos na data da partida** (`team_roster_history`).

- É um índice com chaves, sem nenhum dado da partida copiado.

### 10.2 Visão geral

Vitórias e derrotas, win rate, partidas, rounds, mapas, CT/TR, forma recente, melhor e pior mapa (mínimo de 3 partidas no mapa), pistol, opening, trade, economia (`cs2.economy.v1`), pós-plant, retake, evolução.

### 10.3 Comparação dos jogadores

Mostra CS2 PRO Score, ADR, KAST, rating, HS%, opening, trade, clutch, utilitária, flash assists, DNA (**radar oficial**, um por membro), Arsenal, por mapa e por CT/TR. Tudo vem das fontes oficiais.

### 10.4 Team Chemistry (pares)

Fonte: `round_events` (kills com tempo e participantes) e `round_players`.

| Indicador                       | Definição                                                                       |
| ------------------------------- | ------------------------------------------------------------------------------- |
| Trade por dupla                 | A matou o algoz de B em ≤ 5 s (`TRADE_WINDOW_SECONDS`) ÷ mortes de B com A vivo |
| Apoio ao entry                  | quem trada ou dá flash assist nos opening deaths/kills do entry                 |
| Flash assist por dupla          | kills de B com flash de A                                                       |
| Aberturas apoiadas              | openings do time seguidos de kill do parceiro em ≤ 5 s                          |
| Conversão de vantagem por dupla | rounds ganhos depois de 5v4 criado pelo par                                     |
| Rounds compartilhados           | win rate dos rounds em que A e B sobreviveram até X s (descritivo)              |
| Sem trade recorrente            | % de mortes do jogador sem trade                                                |

Regras:

- Mínimo de 30 ocorrências por par para destacar.
- Sempre mostra amostra (rounds e partidas).
- O texto padrão é "associação observada", **nunca** causalidade.

### 10.5 Evolução e escalações históricas

- Janelas de 5, 10 e 20 partidas, mais comparação entre períodos.
- `team_roster_history(team_id, user_id, event, roster_type, admin_role, sport_roles, at)`.
- Cada partida é avaliada com a escalação **vigente na data**. Partidas de uma formação anterior levam o rótulo "formação anterior" e ficam fora do agregado do elenco atual por padrão (com filtro para incluir).

### 10.6 Snapshots

`team_analytics_snapshots(team_id, contract_version, window, input_digest, payload, computed_at)`: cache do agregado, recalculado quando muda `input_digest` (lista de `team_matches` + escalação). Não é fonte de verdade.

## 11. MVP do time por partida — `cs2.team-match-mvp.v1` [DECISÃO]

- **Doc:** `TEAM_MATCH_MVP.md`, criado no T8.
- **Elegíveis:** membros reconhecidos na partida **com `match_metrics` oficial**, o que depende do G3.
- **Estados:**
  - `MVP` (≥ 3 elegíveis com métricas);
  - `PARTIAL` (MVP entre os que têm métricas, com aviso de cobertura);
  - `INSUFFICIENT_SAMPLE` (< 2 com métricas, sem MVP).
- **Normalização:** dentro da partida, entre os elegíveis (min-max por componente; valor nulo fica fora do componente e o peso é redistribuído; NULL ≠ 0).

| Componente (fonte oficial)                             | Peso |
| ------------------------------------------------------ | ---- |
| rating (`match_metrics.rating`)                        | 0,25 |
| ADR                                                    | 0,15 |
| KAST                                                   | 0,12 |
| opening líquido (first_kills − first_deaths)           | 0,12 |
| trade_kills                                            | 0,08 |
| clutch_wins                                            | 0,10 |
| utility_damage                                         | 0,06 |
| flash_assists                                          | 0,06 |
| kills em rounds ganhos (de `round_players` × vencedor) | 0,06 |

- **Desempate:** rating, depois ADR.
- **Motivos exibidos:** os 3 componentes de maior contribuição, com valor real ("ADR 98 · 3 clutches · +4 opening").
- **Persistência:** `team_match_mvp(team_match_id, contract_version, member_id, score, components jsonb, state)`. Gera o histórico de MVPs por jogador.
- Não altera o CS2 PRO Score.
- O selo **MVP DO TIME — [NICK]** aparece no card, no detalhe, no histórico, nas estatísticas e no perfil público (só se a partida e o membro forem públicos; senão, "MVP: Jogador").

## 12. Revisão coletiva

- **Achados determinísticos** (v1 §8.3), cada um com: evidência, partida, round, tick, link `/matches/$id?tab=replay&round=&tick=`, amostra e impacto (rounds afetados).
  - **Erros:** 5v4 perdido, entrada sem trade, plant perdido, eco perdida com dano baixo, retake perdido com vantagem.
  - **Acertos:** 4v5 convertido, anti-eco limpo, retake ganho, trade consistente.
- **Sessões:** `team_reviews` com pergunta, rounds e status, e `team_review_actions` com no máximo 2 ações abertas por sessão. As ações aparecem na Visão geral até serem concluídas ou substituídas.
- O tom é de decisão de equipe, sem ranking de culpados.

## 13. Tactical Lab — prancheta colaborativa em tempo real

- **Base:** `shapes.ts` (VGL 7.0) evoluído para o `shapesSchema v2` (aditivo):
  - novas ferramentas: zona, tokens de jogador e CT/TR, smoke, flash, molotov, HE, bomba, marcador de posição, rota;
  - camadas;
  - nível superior/inferior.

  Usa o radar oficial (`maps.ts`, 10 mapas) e nenhum mapa genérico.

- **Estratégia:** `team_tactical_boards(id, team_id, map, side, kind, situation, title, version, archived, source_match_id/round/tick, …)`.
  - Tipos: default, execute, retake, anti_eco, post_plant, defense, setup, rotation, free.
  - Até 12 passos, cada um com responsável, ação, utilitária obrigatória, tempo, posição, observação, abortar e plano B.
- **Persistência:**
  - `team_tactical_board_versions`: snapshot completo a cada "salvar versão" e a cada N operações;
  - `team_tactical_board_operations`: log de operações estruturais (`add/update/delete` por `shape_id`, `seq` monotônico por board, `base_seq`, autor).
- **Tempo real:**
  - Supabase Realtime **Broadcast** (operações e cursores, transitórios) + **Presence** (quem está no board), canal `team-board:<board_id>`;
  - operações estruturais são **confirmadas pelo servidor** (RPC `apply_board_ops` checa o membro, a permissão `edit_board` e o `base_seq`, grava e devolve o `seq`) e só então são retransmitidas;
  - cursores nunca vão para o banco.
- **Conflitos:**
  - último escritor vence **por forma**, com `seq` do servidor;
  - excluir é lápide;
  - editar uma forma excluída é descartado com aviso;
  - na reconexão, o cliente busca as operações depois do último `seq` conhecido;
  - um `base_seq` muito antigo devolve o snapshot e reaplica as operações pendentes.
- **Plano B, se o Realtime do Lovable Cloud não estiver disponível ou autorizável** (teste obrigatório no início do T11):
  - `postgres_changes` em `team_tactical_board_operations` (tabela adicionada à publicação, com RLS de membro);
  - se nem isso estiver disponível, polling de 1 s sobre as operações, com presença por heartbeat.

  A escolha final é documentada em `TEAM_TACTICAL_COLLABORATION.md`.

- **Replay → prancheta:** posições **amostradas** dos membros no tick (contrato `cs2.replay-segment.v1`), com o rótulo "posições observadas na amostra, não um movimento contínuo".
- **Planejado × executado** (T12+):
  - sobrepõe as posições do passo planejado às trajetórias observadas em rounds vinculados;
  - mostra distância por jogador, timing, utilitária observada (detonações) e resultado;
  - mostra a cobertura (`TRAJECTORY_GAP` explícito).
- **Modo apresentação:** tela cheia, um passo por vez, controles por teclado e toque.

## 14. Team Playbook

Biblioteca sobre `team_tactical_boards`, com:

- criar, duplicar, editar, arquivar, favoritar (`team_board_favorites`);
- categorias (mapa, lado, tipo, situação);
- versionar (versões);
- apresentar;
- vincular a uma partida e a rounds reais.

Também prepara importação e modelos por mapa (estrutura vazia). **Lineups curadas não são geradas.**

## 15. Opponent Analysis (T14)

- `team_opponents` com nome, TAG e notas, mais `team_opponent_matches`: partidas canônicas **já existentes na plataforma** e acessíveis ao time, ligadas pelo usuário.
- Relatório com:
  - mapas;
  - CT/TR;
  - entradas (sítio e jogador);
  - posições recorrentes (presença);
  - utilitárias (detonações);
  - pistol;
  - economia;
  - retakes.
- Cada item é marcado como "observado (N partidas)" ou "hipótese". Abaixo de 3 partidas, o relatório mostra "amostra pequena: tendências não conclusivas".
- Sem scraping de fontes externas.

## 16. Team Coach (T13)

- Módulo isolado `src/lib/team/coach/*` com o próprio prompt (`team-coach-v1`).
- Reusa `coachProvider.server.ts` (OpenRouter, sem fallback OpenAI) **sem alterar** o prompt nem o contexto do AI Coach individual.
- **Contexto:** só as leituras autorizadas do time (agregados `cs2.team-analytics.v1`, química, MVPs, revisões e ações abertas, playbook resumido), nunca o histórico privado bruto de cada membro.
- Limites de mensagens por hora por time.
- Cada recomendação cita a evidência (métrica, amostra, partida, round).

## 17. Calendário e treinos (T15)

`team_practice_sessions`, com: data, mapa, objetivo, presença por membro, exercícios atribuídos (links do treino existente), ações de revisão vinculadas e observações. Pode vir depois do núcleo; está no roadmap.

## 18. Tutoriais obrigatórios

- Estende o motor existente: categoria nova `team` em `TutorialCategory` e campo novo **`requiredOnFirstUse: string`** (id da área).
- Um guard de rota (`useFirstUseTutorial(areaId)`) inicia o tutorial antes de liberar a área quando `guided_tour_progress.completed_at` é nulo.
- O progresso usa **a mesma tabela** `guided_tour_progress`, sem uma tabela nova.
- Revisitáveis em `/support`.
- Os 23 tutoriais da §20 da missão são os IDs `team-*`, registrados nas fases de cada área. Doc: `TEAM_TUTORIALS.md`.

## 19. Navegação e rotas

- **Área nova `team`** em `navAreas` (6º ícone no celular, G5):
  - visível quando o usuário tem time, solicitação ou convite pendente;
  - caso contrário, aparece como "Times", com a explicação e o CTA de ativação.
- **Rotas:**
  - `/team`: visão geral;
  - `/team/roster`;
  - `/team/matches`;
  - `/team/stats`;
  - `/team/chemistry`;
  - `/team/lab` (prancheta + playbook);
  - `/team/review`;
  - `/team/recruit` (Player Finder, candidaturas, vagas, tryouts);
  - `/team/opponents`;
  - `/team/calendar`;
  - `/team/settings`;
  - `/team/activate`;
  - `/teams`: "Buscar Times", com abas Encontrar equipes / Encontrar jogadores / Minhas candidaturas / Criar equipe (que leva para a ativação);
  - **públicas:** `/t/$slug`, `/teams/compare`, `/team/invite/$token`;
  - **admin:** `/admin/teams`.
- "Buscar Times" entra no menu do usuário e também no `/profile`.

## 20. Modelo de dados (resumo; detalhe e RLS em `TEAM_DATA_GOVERNANCE.md`)

Nada equivalente existe hoje **[FATO]**. A lista conceitual da missão foi revisada:

| Conceito da missão                                                                                            | Decisão                                                                                      |
| ------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| teams, team_members, team_invites, team_feature_requests, team_roster_history, team_admin_events              | tabelas novas (T1/T2)                                                                        |
| team_public_profiles                                                                                          | **colunas em `teams`** (relação 1:1, leitura pública só por server function em lista branca) |
| team_recruitment_listings, team_player_preferences, team_applications, team_candidate_favorites, team_tryouts | tabelas novas (T5/T6)                                                                        |
| team_matches, team_match_players, team_match_mvp, team_analytics_snapshots                                    | read models novos (T8/T9)                                                                    |
| team_demo_uploads, team_demo_distributions                                                                    | novos (T9/T10); `distributions` é o registro por jogador exigido no G3                       |
| team_tactical_boards, team_tactical_board_versions, team_tactical_board_operations, team_board_favorites      | novos (T11); playbook = boards + favoritos (não há tabela `team_playbooks` separada)         |
| team_reviews, team_review_notes                                                                               | `team_reviews` + `team_review_actions` (T12)                                                 |
| team_notifications                                                                                            | **reusa `notifications`** (categoria `team`)                                                 |
| team_tutorial_progress                                                                                        | **reusa `guided_tour_progress`**                                                             |
| (adversários e treinos)                                                                                       | `team_opponents`, `team_opponent_matches` (T14); `team_practice_sessions` (T15)              |
| bucket                                                                                                        | `team-media` privado (logo/banner), URLs assinadas curtas (T4)                               |

Cada fase tem a **própria migration aditiva** (sem uma migration gigante), registrada no repositório e aplicada no Lovable Cloud, com uma sonda de RLS/IDOR em bloco DO com rollback.

## 21. G3 — distribuição de 1 demo para os 5 perfis (T10)

Fluxo real confirmado (§1). Mudança **mínima e aditiva** em `processJob`, atrás da flag `TEAM_FANOUT_ENABLED` (desligada por padrão; ligada em produção só depois da validação):

1. **Condição de entrada:** o upload está em `team_demo_uploads` com um time `active`, e quem enviou tem a permissão `upload_demo`.
2. **Depois** da projeção de quem enviou (inalterada), com o `match` já parseado em memória (o parser roda **uma vez**):
   - para cada membro ativo do time, exceto quem enviou, com SteamID64 verificado presente nos participantes **e** no mesmo `team` da partida de quem enviou **e** com consentimento registrado:
     1. `computeMetrics(match, participantKey)` + `extractFeatures`, as mesmas funções oficiais;
     2. RPC nova **`persist_team_member_projection`** (service role):
        - valida no banco a associação, o time ativo e o SteamID verificado;
        - grava `match_participants.internal_player_id` daquele participante (só se estiver nulo ou já for o mesmo jogador);
        - chama a mesma lógica de upsert de `match_metrics`/`match_features` por `(match_id, player_id)`, sem tocar nas colunas exclusivas do dono em `matches`.

        A operação é idempotente. **Não** reaproveita a ausência de checagem de `job.player_id` em `persist_demo_projection`.

     3. `refreshPlayerDnaSnapshot(db, memberPlayerId)` (best-effort, como hoje).
   - Cada membro roda em um `try` isolado: a falha de um não afeta os outros nem o job.
3. **Registro por jogador:** `team_demo_distributions(upload_id, job_id, member_id, state, reason, at)`, com estados `identified | eligible | projected | already_present | skipped | failed`.
4. **Reprocessamento:** a chave `(match_id, player_id)` impede duplicação.
5. **Testes:**
   - unitários da elegibilidade;
   - integração com fixture (projeção dupla idempotente, falha parcial);
   - fila, recuperação e concorrência (suítes existentes R11/queue verdes);
   - prova em produção com demo local (Downloads) e 2+ contas de teste com Steam verificado. **[HIPÓTESE]** As contas de teste precisam de Steam verificado; se não tiverem, o G3 é validado com as contas que tiverem, e a lacuna fica documentada.
6. **Fora do escopo:** parser, worker do Railway, filas, attestation, `pro-score-v1`, DNA (fórmulas).

## 22. Segurança (checklist por fase)

- RLS em todas as tabelas privadas e nenhum grant para `anon`.
- Escritas só via RPCs `SECURITY DEFINER` com checagem de papel e permissão, zod no servidor e UUIDs validados.
- Payloads limitados (jsonb ≤ 256 KB por estratégia, ≤ 200 formas por passo).
- Limite de taxa em lookup, convites e candidaturas.
- Leituras públicas só por server function em lista branca: sem e-mail, sem SteamID, sem IDs internos de usuário. Membros são expostos por `member_id` aleatório.
- Slug não revela times não publicados nem suspensos.
- Tokens: só o hash no banco, expiração e uso único.
- Testes de IDOR em todas as fases: usuário externo, membro removido, membro sem permissão, owner, coach, player, admin master, alteração de outro time, slug, token reutilizado ou expirado, candidatura indevida, time suspenso.

## 23. Roadmap e PRs

Cada fase pode ter mais de um PR. Cada PR segue o ciclo: CI verde (Main required gates) → merge via REST → deploy no Lovable → bundle conferido → smoke em produção → checkpoint.

| Fase | Entrega                                                                                                                                        | Migration                       | PRs estimados |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- | ------------- |
| T0   | este plano, governança, checkpoint                                                                                                             | —                               | 1             |
| T1   | solicitações, teams, members, roster history, admin events, helpers e RPCs; admin básico de aprovação                                          | `team_t1_foundation`            | 2             |
| T2   | convites (ID, e-mail, WhatsApp), aceite, notificações, templates de e-mail nos 5 idiomas                                                       | `team_t2_invites`               | 1–2           |
| T3   | área Times (navegação, ativação, criação, elenco, configurações, permissões), associação no `/profile` e no perfil público, tutoriais iniciais | —                               | 2             |
| T4   | perfil público `/t/$slug`, mídia, contato, publicação, comparação pública                                                                      | `team_t4_public` (+ bucket)     | 2             |
| T5   | Team Finder: LFT, anúncios, busca, candidaturas                                                                                                | `team_t5_finder`                | 2             |
| T6   | Player Finder, compatibilidade, favoritos, tryouts                                                                                             | `team_t6_scouting`              | 1–2           |
| T7   | Gestão de Times completa: suspensão, reativação, e-mails por idioma                                                                            | `team_t7_admin` (se necessário) | 1             |
| T9   | upload em nome do time e detecção de partidas do time (`team_matches`)                                                                         | `team_t9_matches`               | 1             |
| T10  | G3: distribuição, registro, testes de pipeline                                                                                                 | `team_t10_fanout`               | 1–2           |
| T8   | analytics, comparação, química, evolução, escalações, MVP                                                                                      | `team_t8_analytics`             | 2–3           |
| T11  | Tactical Lab em tempo real, replay → prancheta                                                                                                 | `team_t11_lab`                  | 2–3           |
| T12  | revisão, ações, playbook, apresentação, planejado × executado                                                                                  | `team_t12_review`               | 2             |
| T13  | Team Coach                                                                                                                                     | `team_t13_coach` (limites)      | 1             |
| T14  | Opponent Analysis                                                                                                                              | `team_t14_opponents`            | 1             |
| T15  | Calendário                                                                                                                                     | `team_t15_calendar`             | 1             |
| T16  | tutoriais completos, `/support`, i18n, celular, acessibilidade                                                                                 | —                               | 1–2           |
| T17  | validação final, `TEAM_FINAL_VALIDATION.md`, relatório                                                                                         | —                               | 1             |

**[DECISÃO]** O **T9 e o T10 vêm antes do T8**. O MVP e as métricas por membro dependem de `match_metrics` dos 5 jogadores. Sem o G3, o T8 só seria validável para quem enviou a demo.

**Escala:** ~25–30 PRs. A execução segue fase a fase, com checkpoint em `TEAM_CHECKPOINT.md` a cada merge, para poder continuar entre sessões sem perder o estado.

## 24. Testes obrigatórios

Os da §28 da missão, mapeados por fase em `TEAM_CHECKPOINT.md`:

- funcionais;
- segurança;
- prancheta com 2–3 usuários em navegadores diferentes (cursores, desenho simultâneo, conflito, reconexão, histórico, recarregar a página);
- multilíngue com as contas de teste nos 5 idiomas (interface, e-mails, notificações, tutoriais, datas, formulários, erros, textos longos);
- produção em desktop, celular e tablet;
- console, performance, RLS, logs, e-mails reais, URLs públicas, sincronia do deploy;
- paridade i18n do módulo `team` e dos templates de e-mail.

## 25. O que não muda

- Parser Python, demoparser2, Rust/WASM, worker e runtime do Railway.
- Filas, attestation, retenção.
- Canonical Match Engine e contratos RAW/CANONICAL, exceto a gravação estreita de `internal_player_id` de membro verificado no T10, autorizada pelo G3.
- `pro-score-v1`, Player DNA (dimensões, pesos, snapshots, radar), `arsenal-v1`.
- AI Coach individual (prompt e contexto) e configuração do OpenRouter.
- Match Room e componentes VGL publicados (só recebem pontos de entrada aditivos, como "Levar para a prancheta").
