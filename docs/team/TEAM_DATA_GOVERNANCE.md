# CS2 PRO TIMES — Governança de dados

Este documento complementa `TEAM_IMPLEMENTATION_PLAN.md` (v2). Ele define quem lê e escreve cada dado, o que é público, o consentimento e a retenção. Toda migration da função Times deve respeitar este documento; uma mudança aqui exige atualizar o plano.

## 1. Princípios

1. **Fonte única.** As métricas individuais vêm só das fontes oficiais (`match_metrics`, snapshots do DNA, `pro-score-v1`, `arsenal-v1`). Os dados da função Times são read models, índices e agregados de time. Nenhum fato de partida é copiado.
2. **NULL ≠ ZERO.** Valor ausente nunca vira 0, nunca entra em média nem em denominador. Os estados OBSERVED / PARTIAL / NOT_OBSERVED / NOT_MEASURED / UNAVAILABLE / INSUFFICIENT_SAMPLE / UNKNOWN são exibidos.
3. **Identidade por prova.** Um membro só é reconhecido em uma partida pelo SteamID64 verificado por OpenID (`readVerifiedSteamId64`). O nick é sugestão, nunca prova.
4. **Consentimento explícito.** Entrar em um time (aceite) registra `consented_at` e a versão do texto de consentimento. Sair revoga o acesso dos colegas na hora.
5. **Público só por lista branca.** Toda leitura pública (perfil do time, comparação, finder para visitantes) passa por server function que monta a resposta campo a campo. Nada público lê tabela direto.
6. **Escrita só por RPC.** As tabelas de Times não têm grant de INSERT/UPDATE/DELETE para `authenticated`. Toda escrita passa por RPC `SECURITY DEFINER` (`search_path=''`) que checa papel, permissão, estado do time e limites.
7. **Sem dados de terceiros.** E-mail, SteamID, `user_id`, `player_id` e `auth.uid` de outros usuários nunca vão para o cliente. Membros são referenciados por `team_members.id`.

## 2. Matriz de acesso

Legenda: R = lê, W = escreve (via RPC), — = sem acesso. "Membro" = membro ativo (`left_at is null`) do time em questão.

| Tabela                                                        | Dono do registro                          | Membro                     | Owner                             | Admin master          | Visitante/anon | Público via server fn                                           |
| ------------------------------------------------------------- | ----------------------------------------- | -------------------------- | --------------------------------- | --------------------- | -------------- | --------------------------------------------------------------- |
| team_feature_requests                                         | R (próprias), W (criar/cancelar/corrigir) | —                          | —                                 | R, W (decidir)        | —              | —                                                               |
| teams                                                         | —                                         | R                          | R, W (config.)                    | R, W (suspender etc.) | —              | campos públicos se `is_public` e `status='active'`              |
| team_members                                                  | R (própria linha)                         | R (time)                   | R, W                              | R                     | —              | nick/avatar só se o membro tem perfil público e `show_publicly` |
| team_roster_history                                           | —                                         | R                          | R                                 | R                     | —              | —                                                               |
| team_admin_events                                             | —                                         | —                          | R (do próprio time, sem o ator)   | R                     | —              | —                                                               |
| team_invites                                                  | R (convidado)                             | R se `invite`              | R, W                              | R                     | —              | — (o token é validado por RPC)                                  |
| team_player_preferences (LFT)                                 | R, W                                      | —                          | R (via Player Finder, campos LFT) | R                     | —              | campos LFT quando o perfil público e o LFT estão ligados        |
| team_recruitment_listings                                     | —                                         | R                          | R, W (`publish_listing`)          | R, W (desligar)       | —              | campos do anúncio se o time é público                           |
| team_applications                                             | R, W (candidato)                          | R se `manage_applications` | R, W                              | R                     | —              | —                                                               |
| team_candidate_favorites, team_tryouts                        | candidato R (tryout próprio)              | R se `manage_applications` | R, W                              | R                     | —              | —                                                               |
| team_matches, team_match_players, team_match_mvp              | —                                         | R                          | R                                 | R                     | —              | partidas marcadas públicas de time público                      |
| team_analytics_snapshots                                      | —                                         | R                          | R                                 | R                     | —              | agregados de time público                                       |
| team_demo_uploads, team_demo_distributions                    | quem enviou R                             | R                          | R                                 | R                     | —              | —                                                               |
| team_tactical_boards / versions / operations / favorites      | —                                         | R; W se `edit_board`       | R, W                              | R                     | —              | —                                                               |
| team_reviews, team_review_actions                             | —                                         | R; W se `manage_reviews`   | R, W                              | R                     | —              | —                                                               |
| team_opponents, team_opponent_matches, team_practice_sessions | —                                         | R; W conforme a permissão  | R, W                              | R                     | —              | —                                                               |
| notifications (categoria `team`)                              | R (próprias)                              | —                          | —                                 | —                     | —              | —                                                               |
| guided_tour_progress (ids `team-*`)                           | R, W (próprio)                            | —                          | —                                 | —                     | —              | —                                                               |

As funções auxiliares (STABLE, SECURITY DEFINER, sem `anon`) são:

- `is_team_member(team_id)`;
- `team_member_role(team_id)`;
- `team_can(team_id, permission)`;
- `my_active_team()`;
- `is_admin_master(auth.uid())` (já existe).

## 3. Leitura dos dados dos colegas

- **Métricas, DNA, score e Arsenal:** a server function confirma `is_team_member` com o cliente do usuário. Só então lê, com o cliente admin no servidor, as fontes oficiais dos membros ativos, e devolve os campos em lista branca (mesmo padrão de `publicProfile.functions.ts`).
- **Partidas do time:** só as que estão em `team_matches`. Os fatos (rounds, eventos, trajetórias) são lidos no servidor, filtrados à partida do time e sem SteamIDs.
- **Escopo de tempo:** um membro vê partidas do time de qualquer data, mas o agregado do "elenco atual" usa a escalação vigente na data (`team_roster_history`).
- **Ex-membro:** depois de sair, deixa de ver o time. Os dados pessoais dele **continuam nas partidas do time em que jogou** (são fatos da partida). A identificação nominal dele no time aparece como "Ex-membro" para os colegas e não aparece no perfil público do time.

## 4. Dados públicos (lista branca)

**Perfil do time:**

- nome, TAG, slug, logo e banner (URL assinada curta), país/região, idiomas, descrição, história, objetivos;
- tipo de time, técnico (nome só se público), elenco (ver abaixo);
- agregados `cs2.team-analytics.v1` com amostra, mapas, CT/TR;
- partidas públicas (mapa, data, placar, MVP);
- conquistas registradas;
- vagas;
- contato oficial do time.

**Membro no perfil público do time:**

- nick e avatar **somente** se `player_profiles.public_profile = true` **e** `team_members.show_publicly = true`;
- caso contrário, "Jogador" + função esportiva.

**Nunca público:**

- e-mail de membros, SteamID, `user_id`/`player_id`;
- candidaturas, convites, tryouts, favoritos;
- prancheta, revisões, adversários, calendário;
- distribuições de demo, eventos de admin.

## 5. Consentimento

- **Texto de consentimento versionado** (`TEAM_CONSENT_VERSION`), mostrado no aceite de convite, na aceitação de candidatura e na criação (para o owner). Ele diz o que os colegas e o técnico passam a ver:
  - métricas oficiais, CS2 PRO Score, DNA, Arsenal;
  - partidas jogadas com o time;
  - que demos enviadas pelo time alimentam o perfil individual do membro (G3).
- **Registro:** `team_members.consented_at`, `team_members.consent_version`.
- **Revogação:** sair do time. O membro pode também **desligar a distribuição G3 para si** (`team_members.fanout_opt_out`); nesse caso, a demo do time não projeta para ele.

## 6. Retenção

| Dado                                    | Retenção                                                                                                                                                                                                       |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Time dissolvido (`archived`)            | 30 dias (G5); depois disso, purge de estratégias, revisões, candidaturas, convites, favoritos, tryouts, snapshots e read models. `team_admin_events` e `team_roster_history` ficam anonimizados para auditoria |
| Time suspenso                           | sem purge automático                                                                                                                                                                                           |
| Convites                                | expiram em 7 dias; os expirados ou usados são apagados em 90 dias                                                                                                                                              |
| Candidaturas                            | expiram em 15 dias sem resposta; apagadas em 180 dias depois de encerradas                                                                                                                                     |
| Operações da prancheta                  | compactadas em versão a cada 500 operações; as operações anteriores à última versão são apagadas em 30 dias                                                                                                    |
| Mídia (logo/banner)                     | apagada junto com o purge do time                                                                                                                                                                              |
| Métricas individuais projetadas pelo G3 | pertencem ao perfil do jogador e seguem a retenção individual existente (não são apagadas quando ele sai do time)                                                                                              |

## 7. Limites

- Times: 5 titulares + 2 reservas + 1 técnico; 1 time ativo por usuário; 1 solicitação pendente por usuário.
- Convites: 10/dia por time; 30 pendentes por time.
- Candidaturas: 10 abertas por jogador; 1 por time por vez.
- Estratégias: 300 por time; 12 passos; 200 formas por passo; 256 KB por estratégia.
- Operações em tempo real: 20/s por usuário, com lotes de até 50 operações.
- Team Coach: limite por hora por time, documentado no T13.
- Mídia: logo ≤ 1 MB (PNG/JPEG/WebP, quadrado), banner ≤ 3 MB.

## 8. Auditoria

- `team_admin_events` registra tudo o que o admin master faz e as ações centrais do owner: renomear, transferir, dissolver, publicar/despublicar, mudar permissões.
- `team_roster_history` registra toda mudança de escalação.
- `team_demo_distributions` registra cada decisão do G3 por jogador, com o motivo.
