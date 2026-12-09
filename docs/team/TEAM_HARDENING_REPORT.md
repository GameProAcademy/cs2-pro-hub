# CS2 PRO TIMES — Hardening e prontidão de produção (2026-12-09)

A missão foi a etapa final de hardening do módulo Times (T0–T17) e a ativação automática do modo jogador. Antes de implementar, auditei `main`, o banco de produção (Lovable Cloud), as migrations, as funções, os fluxos e a documentação.

Ficaram inalterados: parser, Railway, filas, contratos RAW/CANONICAL, `DemoIngestPanel.tsx`, `pipeline/client.ts`, AI Coach individual, CS2 PRO Score, DNA e Arsenal.

## A. Implementações

### Já estava correto (reaproveitado, sem retrabalho)

- **Pedido de equipe com aprovação do admin master** (T1): `team_feature_requests`, `admin_decide_team_request` (aprovar, rejeitar ou pedir correção, com motivo obrigatório), histórico em `team_admin_events` e o `TeamAdminPanel` com fila, filtro e histórico. A equipe **só passa a existir** depois da aprovação (`create_team_from_request`), então um pedido pendente nunca dá acesso de gestão.
- **Dissolução:** libera os membros na hora; o expurgo acontece em 30 dias (jobs `team-retention` às :23 e `team-retention-media` às :29).
- **Jogador:** Finder, LFT, candidaturas, tryouts, convites (por ID, e-mail e link), RLS em todas as tabelas.
- **Navegação mobile com 5 destinos** (Início, Partidas, Meu jogo, Treino, Times); o Coach é botão flutuante, não destino. Conferido e **não alterado**.

### Corrigido (achados reais da auditoria)

1. **Autodecisão do admin:** o admin master conseguia aprovar o próprio pedido e moderar uma equipe da qual é membro. Agora isso é bloqueado (`TEAM_SELF_DECISION`) — migration `20261209040000`.
2. **G3 confiava em SteamID editável:** `player_profiles.steam_id` pode ser editado pelo dono da linha. O reconhecimento (T9) e a distribuição (T10) passaram a aceitar só SteamID verificado por OpenID (`player_identities`) — migration `20261209060000`.
3. **G3 sobrescrevia dados existentes:** com `already_present`, ainda reescrevia `match_metrics` e `match_features`. Agora não toca em nada (mesma migration). O harness falha sem a correção.
4. **G3 nunca encontraria candidatos em produção:** buscava pelo campo de perfil, que está vazio para todos. Agora busca pelas identidades verificadas.
5. **Vínculo prancheta ↔ partida:** a RPC não validava mapa nem rodada e não avisava os outros usuários. Agora valida os dois e transmite `meta` em tempo real — migration `20261209050000`.
6. **Tutorial em página bloqueada:** abria o tutorial de uma página que o usuário não pode usar, e ele ficava travado. Agora espera o estado autorizado e só abre se a página estiver liberada.
7. **Conta ainda não ativada (3 partidas):** era levada para `/setup` em `/team`, e o convite aceito também levava a `/setup`. Pela decisão do dono, a área de jogador foi liberada; em seguida, as Configurações também, porque sair ou dissolver uma equipe nunca pode ficar bloqueado.
8. **"—" no lugar do nome:** jogador sem apelido agora aparece como `#<ID público>` ou "Jogador" (partidas, estatísticas, MVP, tryouts, presença na prancheta, painel admin).
9. **Team Coach:** mostrava markdown cru. Agora usa o renderizador seguro do Coach (#539).
10. **Modo apresentação no celular:** abria deslocado. Agora é renderizado em portal (#540).

### Implementado nesta etapa

- **Menu dinâmico autorizado** (`src/lib/team/teamNav.ts`): jogador, pedido pendente, pedido com correção pedida, aprovado sem equipe criada, rejeitado, membro conforme permissões, equipe suspensa, equipe dissolvida ou expurgada. A mesma fonte alimenta o menu lateral, a barra de seções do mobile, os atalhos de `/team`, o `TeamAccessGate` e o disparo de tutoriais.
- **`PlayerHub` em `/team`** com a faixa de status do pedido e o motivo da decisão.
- **E-mails nos 5 idiomas:** `request_received` e `team_dissolved`, mais um aviso dentro do app para os admins sobre pedidos novos.
- **UI de vínculo prancheta ↔ partida** (`BoardMatchLink`).
- **Química por dupla** `cs2.team-pair-chemistry.v1`: trades, abates após flash, assistências e flashes no colega, por 100 rodadas juntos. Só aparece com ≥ 60 rodadas e 3 partidas juntos; abaixo disso, mostra "amostra insuficiente". Nada é estimado.
- **Documentação:** `TEAM_G3_ACTIVATION.md` (auditoria e procedimento exato de ativação) e `TEAM_EMAILS.md` (auditoria e lacuna de bounce).

### PRs

| PR   | Conteúdo                                                                                                             |
| ---- | -------------------------------------------------------------------------------------------------------------------- |
| #541 | H1: modo jogador, menu dinâmico, gates, autodecisão, e-mails                                                         |
| #542 | H2: vínculo prancheta ↔ partida, química por dupla, nomes                                                            |
| #543 | H3: G3 verificado e sem sobrescrita; tutorial em página bloqueada; área de jogador antes da ativação; docs de e-mail |
| #544 | H4: configurações antes da ativação; nomes no painel admin                                                           |
| este | H5: comparação de até 4 (função pura + teste), relatório e checkpoints                                               |

## B. Banco de dados

- **14 migrations de Times anteriores** verificadas como registradas em `supabase_migrations.schema_migrations`.
- **Novas**, todas aplicadas em produção e registradas:
  - `20261209040000_team_hardening`: `admin_decide_team_request` e `admin_set_team_state`;
  - `20261209050000_team_board_link`: `link_team_board`;
  - `20261209060000_team_g3_verified_steam`: `team_verified_steam` (só `service_role`), `team_detect_match`, `persist_team_member_projection`.
- Nenhuma tabela nova, nenhuma política alterada e nenhum dado existente modificado. A exceção, declarada abaixo, é o `purge_after` recuado da equipe descartável do teste.

## C. Segurança (conferido no banco de produção)

- As **28 tabelas de Times** têm RLS ligado. Nenhuma é lida por `anon` e nenhuma aceita escrita direta de `authenticated`.
- **82 funções de Times**: 79 SECURITY DEFINER, todas com `search_path` fixo. Nenhuma é executável por `anon`. As internas (fanout, retenção, logs, detecção, SteamID verificado) não são executáveis por `authenticated`.
- **Aprovação:** só `is_admin_master` no servidor, nunca para o próprio pedido nem para a própria equipe. O solicitante não escreve na tabela (`permission denied`). Outro usuário não cria equipe a partir do pedido alheio (`TEAM_FORBIDDEN`, IDOR).
- **Respostas da API:** não devolvem e-mail nem SteamID. O token de convite é guardado só como hash.
- **Em produção:** a tentativa do ia@ de suspender a própria equipe foi recusada ("Um administrador não pode decidir sobre a própria equipe"), e a equipe continuou ativa.

## D. Validação

- **Local:**
  - typecheck limpo; lint sem erros;
  - **4111 testes ok**; 1 falha conhecida e só local (`uploadLifecycleConcurrency`, precisa de `initdb`);
  - **harness SQL: 15/15 execuções ok**, cobrindo 16 cenários (T1–T15, hardening, vínculo, G3).
- **CI:** cada PR mergeado com "Main required gates" verde (Quality Gates com web/lint/build, parser, F553 R11.2 EXECUTION e Queue Semantics/Recovery).
- **Gates em `main`:** R5.8.3 Read-Only Release Preflight verde; H.3-E Activation Gate e F553 post-completion **verdes no commit final** de cada merge. A primeira disparada do Activation Gate às vezes falha por corrida entre workflows (`EVIDENCE_MISSING / RUN_NOT_FOUND`) e passa na execução seguinte do mesmo commit. Esse padrão é anterior a esta missão.

## E. Produção (gamepro.network)

- **Publicado** a partir de `main` em `ec71dc75` (#544); o commit deste relatório é publicado em seguida.
- **Fluxo completo com contas reais** (es@ sem ativação, ia@ admin master, br@ membro, teste@ dono):
  1. es@ entra em `/team` em **modo jogador** automático: menu de jogador e 3 cartões.
  2. Pede uma equipe: `pending`, faixa "aguarda aprovação", e-mail `request_received` aceito (pt-BR) e aviso para o admin.
  3. O ia@ tenta suspender a própria equipe: **recusado**. Aprova o pedido da es@: histórico registrado e e-mail `request_approved` aceito.
  4. A es@ vê "aprovado", cria a equipe e passa para o **menu de membro**, limitado pela ativação.
  5. A es@ sobe um **logo descartável** gerado na própria página: 5965 bytes no bucket `team-media`.
  6. A es@ **dissolve**: volta na hora ao **modo jogador**, com "Criar equipe" disponível de novo; a página da equipe antiga mostra o portão.
  7. Com o `purge_after` recuado **só nessa equipe**, o job das 05:23 expurgou os dados: equipe `purged`, histórico e auditoria anonimizados, `logo_path` nulo, arquivo na fila. O job das 05:29 **apagou o arquivo do storage**: 0 objetos e fila vazia.
  8. A retenção rodada de novo deu `purged: 0` (idempotente).
  9. Impressões digitais de DNA, partidas, métricas, participantes e perfis **idênticas** antes e depois.
- **Membro sem permissão** (br@): Recrutamento e Buscar Jogadores mostram o portão; não há tutorial travado.
- **Matriz final: 160/160** (16 páginas × 5 idiomas × desktop 1280 / mobile 375), sem chave crua, sem `**`, sem erro, sem overflow e com `lang` correto.
- **Mobile com emulação real** no navegador embutido (375×812, UA Android, toque): `/team`, só leitura para jogador, Lab ao vivo e modo apresentação em tela cheia.

## F. Pendências (só o que realmente não pôde ser concluído)

| Pendência                                                                          | Motivo                                                                | O que é preciso                                                |
| ---------------------------------------------------------------------------------- | --------------------------------------------------------------------- | -------------------------------------------------------------- |
| G3 em produção (fanout)                                                            | Nenhuma conta tem 3 membros com Steam verificado nem demos de time    | Procedimento em `TEAM_G3_ACTIVATION.md` §3–4                   |
| Partidas do time, MVP, química, relatório de adversário e vínculo com partida real | Dependem de partidas reconhecidas (≥ 3 membros verificados)           | Repetir com dados reais (`TEAM_G3_ACTIVATION.md` §6)           |
| Abertura, trade, compra e sobrevivência por rodada                                 | `round_players` não traz esses campos                                 | Mostrados como indisponíveis; mudança no parser fora do escopo |
| Rastreio de bounce                                                                 | A Hostinger Mail API não tem status de entrega; só `message.received` | Webhook + parser de DSN (`TEAM_EMAILS.md` §3)                  |
| Aparelho físico                                                                    | Validado só em emulação (largura e UA/toque)                          | Teste num celular real                                         |
| Títulos de aba fixos em pt-BR                                                      | Convenção do app inteiro (`head` estático das rotas), não só de Times | Decisão de produto à parte                                     |
| Um único admin master                                                              | O ia@ não pode decidir sobre o próprio pedido; ninguém mais pode      | Ter um segundo admin, se ele precisar pedir uma equipe         |

## G. Estado final

| Funcionalidade                                                               | Estado                                                                                                        |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Modo jogador automático (inclusive antes da ativação)                        | VALIDADO EM PRODUÇÃO                                                                                          |
| Pedido de equipe → pendente → aprovação ou rejeição do admin                 | VALIDADO EM PRODUÇÃO (aprovação); rejeição e correção VALIDADAS COM FIXTURES                                  |
| Bloqueio de autodecisão do admin                                             | VALIDADO EM PRODUÇÃO                                                                                          |
| Menu dinâmico, gates e tutoriais por estado                                  | VALIDADO EM PRODUÇÃO + 14 testes de estado                                                                    |
| Dissolução → modo jogador → expurgo em 30 dias com mídia real                | VALIDADO EM PRODUÇÃO                                                                                          |
| E-mails (convite, pedido recebido, aprovação) nos 5 idiomas                  | VALIDADO EM PRODUÇÃO (recebimento confirmado pelo dono em 08/12 para convites)                                |
| E-mail de dissolução                                                         | VALIDADO COM FIXTURES (paridade nos 5 idiomas); não disparou em produção porque a dona era a única integrante |
| Team Finder, LFT, candidaturas, tryouts e afinidade                          | VALIDADO EM PRODUÇÃO (T5/T6)                                                                                  |
| Comparação de até 4 jogadores                                                | VALIDADO COM FIXTURES                                                                                         |
| Tactical Lab ao vivo (presença, cursores, seq, conflito, reconexão, polling) | VALIDADO EM PRODUÇÃO (T11, 2 usuários)                                                                        |
| Vínculo prancheta ↔ partida                                                  | PUBLICADO, MAS DEPENDENTE DE DADOS REAIS (regras VALIDADAS COM FIXTURES; UI e estado vazio em produção)       |
| Revisão e playbook                                                           | VALIDADO EM PRODUÇÃO                                                                                          |
| Team Coach (OpenRouter, isolado)                                             | VALIDADO EM PRODUÇÃO                                                                                          |
| Analytics, MVP e química por dupla                                           | PUBLICADO, MAS DEPENDENTE DE DADOS REAIS (VALIDADO COM FIXTURES)                                              |
| Adversários e calendário                                                     | VALIDADO EM PRODUÇÃO (relatório depende de partidas reais)                                                    |
| G3 distribuição                                                              | PUBLICADO, MAS DEPENDENTE DE DADOS REAIS (flag desligada; VALIDADO COM FIXTURES)                              |
| Rastreio de bounce                                                           | PENDENTE DE INFRAESTRUTURA EXTERNA                                                                            |
