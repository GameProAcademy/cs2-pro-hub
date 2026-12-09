# G3 — Distribuição da demo do time (Team Demo Fanout): auditoria e ativação

Estado em 2026-12-09: **implementado, endurecido e DESLIGADO** (`TEAM_FANOUT_ENABLED` ausente = desligado). Não ligar antes de cumprir a seção 3.

## 1. Como funciona

1. Um membro envia a demo e marca "demo do time": preferência `upload_as_team`, só para o dono ou quem tem `upload_demo`.
2. O pipeline projeta a partida para quem enviou. O parser roda **uma** vez; nada nos fluxos congelados (`DemoIngestPanel.tsx`, `pipeline/client.ts`) mudou.
3. `afterTeamProjection` (`teamPipeline.server.ts`) registra o upload como demo do time. Se a flag estiver ligada, chama `distributeTeamDemo` (`teamFanout.server.ts`).
4. Para cada colega cujo **SteamID verificado por OpenID** aparece entre os jogadores da partida:
   - as métricas oficiais **dele** são calculadas com as mesmas funções do enviador (`computeMetrics`, `extractFeatures`, `projectionMetricsPayload`);
   - as exclusões de admissão são as mesmas;
   - o resultado vai para `persist_team_member_projection` (só service role).
5. O banco revalida tudo e grava o resultado de cada membro em `team_demo_distributions`.

## 2. Auditoria (2026-12-09)

| Item                         | Como é garantido                                                                                                                                                      | Prova                                                                                    |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Posse                        | `matches` nunca é escrita; o enviador continua dono                                                                                                                   | harness 80: md5 de `matches` igual                                                       |
| Autorização                  | RPC só `service_role`; demo precisa estar em `team_demo_uploads` de equipe ativa com enviador ainda membro                                                            | harness 80 (`permission denied`, `NOT_TEAM_DEMO`)                                        |
| Consentimento                | `consented_at` obrigatório                                                                                                                                            | RPC (`NO_CONSENT`)                                                                       |
| SteamID verificado           | **corrigido**: só `player_identities` STEAM + `openid` + `verified` (`team_verified_steam`). `player_profiles.steam_id` é editável pelo dono da linha e não vale mais | harness 80: SteamID digitado e SteamID de outra pessoa recusados (`STEAM_MISMATCH`)      |
| Jogador e lado               | lado da 1ª rodada de cada participante (`round_players`); só o mesmo lado de quem enviou                                                                              | harness 80 (`OTHER_SIDE`)                                                                |
| Opt-out                      | `fanout_opt_out`                                                                                                                                                      | harness 80 (`OPTED_OUT`)                                                                 |
| Participante já reivindicado | nunca sobrescrito                                                                                                                                                     | harness 80 (`PARTICIPANT_TAKEN`)                                                         |
| Idempotência e duplicidade   | `already_present` quando o membro já tem a partida                                                                                                                    | harness 80                                                                               |
| Não sobrescrever             | **corrigido**: `already_present` não toca mais `match_metrics`, `match_features` nem a reivindicação (antes reescrevia via `ON CONFLICT DO UPDATE`)                   | harness 80: `kills=99` preservado e md5 das features igual; o teste falha sem a correção |
| Falha parcial                | cada membro roda num `try` isolado; a falha é registrada (`failed` + código) sem afetar os outros, o enviador ou o job                                                | `teamT10.test.ts`                                                                        |
| Métricas individuais         | cada colega recebe `computeMetrics(match, chave dele)`; o enviador fica byte a byte igual                                                                             | `teamT10.test.ts`, harness 80 (md5)                                                      |
| DNA                          | atualizado por membro depois da projeção (best effort, igual ao do enviador)                                                                                          | `teamT10.test.ts`                                                                        |
| Reconhecimento (T9)          | **corrigido**: `team_detect_match` também só conta SteamID verificado                                                                                                 | harness 80 (`recognized_count` ignora o não verificado)                                  |

Migration: `20261209060000_team_g3_verified_steam` (aplicada em produção).

## 3. Pré-requisitos para ligar (todos obrigatórios)

1. Pelo menos **3 membros de uma mesma equipe ativa** com Steam vinculado por OpenID.
   - Conferir com: `SELECT count(*) FROM player_identities WHERE platform='STEAM' AND is_verified AND verification_method='openid'` cruzado com `team_members`.
2. Pelo menos **2 demos reais** de partidas que esses membros jogaram juntos, do mesmo lado.
3. Um ambiente de teste ou janela combinada com o dono: a ativação vale para todas as equipes.

## 4. Procedimento de ativação

1. Antes de ligar, tirar as impressões digitais, como no T7:
   - md5 de `matches`, `match_metrics`, `match_participants`, `player_dna_snapshots` e `player_profiles`;
   - md5 específico das linhas dos membros envolvidos.
2. Definir `TEAM_FANOUT_ENABLED=1` no ambiente do servidor web (Lovable Cloud → variáveis do app). **Não** é variável do Railway: o fanout roda no app, depois da projeção.
3. Publicar e confirmar que a variável chegou: o próximo upload marcado como demo do time cria linhas em `team_demo_distributions`.
4. Um membro (dono ou com `upload_demo`) envia uma demo real com a preferência "demo do time" ligada.
5. Conferir:
   - `team_demo_distributions`: uma linha por colega, com `projected`, `already_present` ou `skipped/<motivo>`;
   - cada colega `projected` tem `match_metrics` com os próprios números (não os do enviador) e `match_participants.internal_player_id` igual ao próprio `player_profiles.id`;
   - md5 de `matches` e das métricas do enviador iguais aos de antes;
   - a partida aparece em "Minhas partidas" de cada colega, e o DNA dele é recalculado;
   - reenviar a mesma demo gera `already_present` e nenhuma linha nova.
6. Repetir com um colega que ligou o opt-out (`OPTED_OUT`) e com um do outro lado (`OTHER_SIDE`).

## 5. Desligar (rollback)

- Remover `TEAM_FANOUT_ENABLED` e publicar. Nada mais é distribuído.
- As projeções já feitas são métricas reais dos próprios membros e ficam. Se for preciso removê-las, use `team_demo_distributions` (estado `projected`) para localizar `match_id` e o membro. Isso é decisão do dono, nunca automática.

## 6. Repetir quando houver dados reais

- Os cenários da seção 4 em produção.
- `/team/matches`: detecção com ≥ 3 membros verificados.
- `/team/stats`: MVP e química por dupla (≥ 60 rodadas e 3 partidas juntos).
- `/team/opponents`: relatório com partidas ligadas.
