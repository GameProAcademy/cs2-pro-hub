# CS2 PRO HUB — Função TIME: análise de viabilidade e plano de implementação

- Data: 2026-12-08.
- Base auditada: `main` = `2ab0132b` (merge do #521), produção com o deploy `cb886f30` (bundle `index-Cv7z9xw2`).
- Modo: análise **somente leitura**. Nenhum arquivo do repositório, nenhum dado de produção e nenhuma configuração do Railway ou do Lovable foi alterado.
- Convenção: **[FATO]** = verificado no código ou no banco nesta análise. **[HIPÓTESE]** = inferência ainda a confirmar. **[DECISÃO]** = escolha de produto proposta neste plano.

---

## 0. Veredito

| Parte pedida                                                                                                                       | Viável?           | Mexe no motor/parser?                                                      | Observação                                                                                                                                                                                  |
| ---------------------------------------------------------------------------------------------------------------------------------- | ----------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Menu e área "Time", criar o time, nome bloqueado pelo criador                                                                      | Sim               | Não                                                                        | Tabelas novas e RLS; o nome aparece no perfil de todos por leitura, sem copiar o nome para o perfil de cada um                                                                              |
| Adicionar pelo ID público, convidar por e-mail ou WhatsApp                                                                         | Sim               | Não                                                                        | O ID público de 6 caracteres e o e-mail transacional (5 idiomas) já existem; o WhatsApp é um link `wa.me`, sem API paga                                                                     |
| 5 jogadores + técnico (6º membro ou um dos jogadores)                                                                              | Sim               | Não                                                                        | Papel no time separado do `user_roles` da plataforma                                                                                                                                        |
| Comparar estatísticas, métricas, DNA e PRO Score dos membros                                                                       | Sim               | Não                                                                        | Leitura no servidor, condicionada à associação ao time, com o mesmo padrão do perfil público (`publicProfile.functions.ts`)                                                                 |
| Estatísticas **de time** (mapas, pistol, conversão, trade, plant/retake, onde errou e onde acertou) a partir das demos já enviadas | Sim               | Não                                                                        | Os fatos canônicos já trazem os 10 jogadores de cada partida. Cálculo novo de nível de time, que não concorre com nenhuma métrica individual                                                |
| Prancheta 2D do time (todos desenham, inclusive o técnico)                                                                         | Sim               | Não                                                                        | Reaproveita o desenho tático do VGL 7.0 (`shapes.ts`, `TacticalDrawing`), em uma tabela própria do time                                                                                     |
| **Uma demo alimentar os 5 perfis individuais de uma vez**                                                                          | Sim, tecnicamente | **Sim: precisa de uma mudança aditiva no estágio de projeção da ingestão** | É a única parte que esbarra na regra "não modificar o motor/pipeline". Exige autorização específica sua (Gate G3, §9)                                                                       |
| Casar jogadores da demo "pelos nicks"                                                                                              | Parcial           | Não                                                                        | **[DECISÃO]** O casamento automático usa só o SteamID64 verificado por OpenID (regra que já existe). O nick serve apenas como sugestão que o próprio membro confirma. Nicks mudam e colidem |

**Consigo fazer?** Sim, tudo, desde que você aprove antes os gates da §16: migrations, a mudança aditiva na projeção (se quiser o "1 demo → 5 perfis"), o texto dos e-mails de convite, e contas de teste com 2 a 6 usuários para validar em produção. Sem o Gate G3, entrego a função Time completa, mas a demo enviada pelo time alimenta a área do time e o perfil de quem enviou, e não os perfis individuais dos outros 4.

---

## 1. O que já existe (evidências)

### 1.1 Identidade e perfil

- **[FATO] `player_profiles`** tem as colunas `id, user_id, nickname, country, main_platform, current_level, competitive_goal, role, experience, team, faceit_*, gamersclub_*, steam_id, public_id, public_profile, legacy_public_id…`.
  - A coluna `team` já existe como **texto livre**. Ela é editada em `save_player_profile(_team)` (`src/lib/profile.functions.ts:236-248`).
  - Ela aparece no `ProfileHero` (`src/components/profile/ProfileHero.tsx:97`) e no perfil público (`src/lib/publicProfile.functions.ts:93`, `publicProfile.ts:187`).
  - Em produção: 5 perfis, 1 com `team` preenchido, 2 com o perfil público ativo.
- **[FATO]** O ID público tem 6 caracteres (migration `20261207170000_m2_public_id_six_chars.sql`), com rota pública `/p/$publicId` (`src/routes/p/$publicId.tsx`).
- **[FATO]** O Steam verificado vem de `readVerifiedSteamId64()` (`src/lib/identity/verifiedSteam.ts:47`). Só vale `player_identities` com `is_verified`, `identity_status='verified'` e `verification_method='openid'`.
- **[FATO]** Os papéis da plataforma ficam em `user_roles` (admin/staff). Os papéis de jogo (AWP, entry…) ficam em `player_profile_roles`.

### 1.2 Partidas e ingestão (o ponto crítico)

- **[FATO]** O modelo canônico é escrito só pela rotina `persist_canonical_observation_attached` (comentário em `src/lib/pipeline/persistence.server.ts:1-16`).
- **[FATO]** Cada partida canônica guarda os **10 participantes**:
  - `match_participants`: 10,00 por partida em produção, com `steam_id64`, `team`, `internal_player_id`, `is_target_player`;
  - `round_players`: 10 por partida, com lado, sobrevivência, dinheiro, equipamento, kills, deaths, opening kill/death, `traded`, `trade_kill` por round;
  - `round_events`: kills com posição, granadas com ponto de detonação.
- **[FATO]** A projeção individual (`matches.player_id` + `match_metrics` + `match_features`) é feita **só para quem enviou a demo**:
  - `src/lib/pipeline/jobs.server.ts:760-810` resolve **um** participante;
  - `:1095-1131` chama `computeMetrics(match, participantKey)` e `persistDemoProjection(...)` uma única vez.
- **[FATO]** `persist_demo_projection` (RPC) grava `match_metrics` por `(match_id, player_id)`.
  - Exige que o `_job_id` esteja `processing` com o mesmo `upload_id`.
  - **Não** confere se `job.player_id = _player_id`.
  - **Não** grava `match_participants.internal_player_id`.
- **[FATO]** Em produção, `match_metrics` tem 1,15 linha por partida em média. Algumas partidas já têm 2 jogadores internos, quando duas pessoas enviaram a mesma demo: o canônico deduplica pelo `content_fingerprint`.
- **[FATO]** O acesso às partidas passa por `owns_canonical_match(match_id)`, que dá leitura a quem:
  - é dono de `matches.player_id`;
  - tem `match_participants.internal_player_id` próprio;
  - ou tem um `demo_jobs` próprio que resolveu para a partida.
- **[FATO]** `match_metrics` e `player_dna_snapshots` são lidos por `owns_player(player_id)`.
- **[FATO]** O agregado individual é `loadPlayerOverview(supabase, userId)` (`src/lib/playerData.functions.ts:133`). O perfil público já o chama no servidor para **outro** usuário, com saída em lista branca, sem SteamID (`publicProfile.functions.ts:60-100`). **Este é o padrão a reaproveitar para os colegas de time.**

### 1.3 Peças reaproveitáveis

| Peça                                                                               | Onde                                                                                                                                   | Uso no Time                                                              |
| ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Desenho tático (formas, validação zod, desfazer/refazer, limites)                  | `src/lib/annotations/shapes.ts`, `src/components/real/TacticalDrawing.tsx`, tabela `tactical_annotations` (migration `20261203140000`) | Base da prancheta do time (schema v2 com tokens de jogador e utilitária) |
| Radar 2D (1024 px, níveis, `mapSupport`)                                           | `src/lib/spatial/maps.ts`, `radarAssets.ts` — mapas: ancient, anubis, cache, dust2, inferno, mirage, nuke, overpass, train, vertigo    | Fundo da prancheta e dos mapas do time                                   |
| Movimento, presença, detonações, economia                                          | `src/lib/spatial/movement.ts`, `UtilityDetonations.tsx`, `RealRounds.tsx` (`EconomyFlow`)                                              | Visões de time com os mesmos contratos                                   |
| E-mail transacional (Hostinger Mail API, templates, 5 idiomas, retry sem duplicar) | `src/lib/email/*` (`email.transport.server.ts`, `email.templates.ts`, `email.dispatch.server.ts`)                                      | Convite por e-mail                                                       |
| Notificações                                                                       | tabela `notifications` (`category, type, params, link, read_at`)                                                                       | Convite recebido, aceito, demo do time processada                        |
| Navegação em 5 áreas                                                               | `src/config/navigation.ts` (`navAreas`: home, matches, game, training, coach)                                                          | Nova área `team`, condicional                                            |
| i18n por módulo                                                                    | `src/i18n/locales/<módulo>/<locale>.ts` (38 módulos) + teste de paridade (padrão `vgl7I18n.test.ts`)                                   | Módulo `team`                                                            |
| Radar oficial do DNA                                                               | `src/components/charts/DnaRadarChart.tsx`, `DnaRadarA.tsx`                                                                             | Comparação por membro, sem criar um segundo radar                        |
| `pro-score-v1`, DNA, `arsenal-v1`                                                  | já em produção                                                                                                                         | Exibidos por membro, sem alteração                                       |

### 1.4 O que não existe

- Nenhuma tabela de time, membro, convite ou prancheta de time.
- Nenhuma relação "usuário ↔ usuário": a plataforma é 100% individual hoje.
- Nenhum cálculo de nível de time: pistol do time, conversão, retake, man-advantage.
- Nenhuma rota ou menu `/team`.
- Nenhum envio de demo "em nome do time".

---

## 2. Pesquisa: o que times precisam

### 2.1 Dores relatadas (sites, guias e fóruns)

1. **Revisão em time é diferente de revisão individual.** A revisão de time olha o fluxo de decisão, a estrutura do round, as chamadas de economia e as falhas de coordenação. Misturar as duas leva a culpar indivíduos em vez de diagnosticar o time.
   - Guias recomendam sessões curtas e semanais.
   - Recomendam sair de cada revisão com 1 ou 2 ações concretas.
   - Recomendam não rever sem uma pergunta específica.
   - → **Implicação:** a área do Time precisa de um modo "Revisão" com pergunta, rounds marcados e 1–2 ações registradas. Não basta um placar de números.
2. **Sem notas, o time esquece até o próximo treino.** → Revisões e estratégias têm que ficar salvas e compartilhadas no time.
3. **Os planos desmancham por timing, não por mira.** A prancheta serve para combinar quem joga qual utilitária e quando. Uma prancheta útil precisa de contexto em cada execução: quem inicia, utilitária obrigatória, condição de abortar, plano B. → A prancheta precisa de **fases ou passos** e campos de nota estruturados, não só desenho livre.
4. **Ferramentas de prancheta sem multi-andar** empilham jogadores em mapas como Train. → Nosso radar já tem níveis `default`/`lower`; isso é um diferencial.
5. **Técnico e IGL** são pontos frágeis recorrentes (troca de IGL, falta de adaptação, comunicação). → O papel de técnico precisa de permissões claras, e o "IGL" como função de um jogador.
6. **Dados complexos demais para técnicos amadores** (TCC sobre técnicos de CS2) → visual simples, com mapas e comparações, e menos tabelas cruas.

### 2.2 Métricas que times e técnicos acompanham (referências: bo3.gg, Leetify, guias)

- **Por mapa:** win rate, CT × TR, pistolas.
- **Entradas:** opening duels ganhos / perdidos com trade / perdidos sem trade (formato do Leetify), e **conversão do primeiro kill em round ganho**.
- **Ataque e defesa:** taxa de plant, vitória pós-plant, vitória em retake/hold, conversão de vantagem numérica.
- **Economia:** conversão de force e eco, pistol e anti-eco.
- **Comparação de times ou membros:** trade, suporte, cegos, dano de granada, custo por kill.
- **Clutch** por situação (1v1 … 1v5).
- **Por função:** AWP (kills de AWP), entry (% de entradas), âncora (clutch), suporte (flash assist, trade).

### 2.3 Produtos de referência (padrões de UX)

| Produto                            | Padrão útil                                                                                                               |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| RoundIQ                            | Fluxo Importar → Revisar → Preparar; anotar no mapa; "mover a chamada para o Strat Builder"; workspace pessoal ou de time |
| ValoPlant (Valorant)               | "Replay → estratégia em um clique": qualquer momento do replay vira uma prancheta editável                                |
| csdb.gg Tactical Board             | 5 TR + 5 CT, utilitária e setas no radar real; compartilhar por link                                                      |
| ProStack CS2                       | "Química do stack" e builder por mapa e lado (defaults, execs, anti-eco, retakes)                                         |
| Vodon (r/LearnCSGO)                | Várias visões sincronizadas e anotação em quadro salva como bookmark para o técnico apresentar ao time                    |
| Leetify / Skybox / Noesis / Refrag | Estatísticas pesadas e replay 2D; o Skybox é usado por times profissionais                                                |

### 2.4 Referências de UI (Dribbble/Behance)

- Painéis de time em dark UI: "LOL: Team Dashboard", "CSGO Team Overview", "CSGO Veto Tool: Comparison" (jonathanpprieto).
- Perfil de time em app: "Esportsium Team Profile".
- Twire: "muitos números em layout leve e legível".
- PlayVS: técnico gerenciando agenda, estatísticas e logística em um só lugar.
- **Direção para o CS2 PRO:**
  - manter o design system VGLX que já existe (tokens `--side-ct`, `--side-t`, `--primary`, HUD kit), e não importar um estilo novo;
  - cartões de elenco tipo "line-up de transmissão" (5 cards lado a lado no desktop, carrossel no celular);
  - comparação em "faixas" por métrica, com destaque do melhor e do pior;
  - mapa como peça central nas telas táticas;
  - estados de dado honestos (OBSERVED / PARTIAL / INSUFFICIENT_SAMPLE…) visíveis.

Fontes ao final (§19).

---

## 3. Regras de produto propostas [DECISÃO]

1. **Quem pode participar:**
   - conta CS2 PRO com perfil de jogador ativo (linha em `player_profiles` e onboarding concluído);
   - técnico: só conta e perfil (sem exigência de partidas);
   - para entrar na distribuição de demos do time (§9) e nas estatísticas de time por demo: **Steam verificado por OpenID**. Membro sem Steam verificado aparece com o selo "Steam não verificado"; as estatísticas individuais dele continuam visíveis, mas ele não é identificado nas demos do time.
2. **Tamanho:** até 5 jogadores + 1 técnico. `coach_mode`:
   - `dedicated`: 6º membro, sem vaga de jogador;
   - `player`: um dos 5 jogadores acumula o papel de técnico.

   Mudar o modo é possível nas Configurações (só o dono).

3. **Um time ativo por usuário como jogador** (MVP). O técnico dedicado também participa de 1 time no MVP. Vários times por técnico fica para a v2.
4. **Papéis no time:**
   - `owner` (criador): único que renomeia, dissolve, transfere a posse e muda o `coach_mode`;
   - `coach`;
   - `player`.

   Permissões delegáveis pelo dono, cada uma ligada ou desligada por membro:
   - `can_invite`;
   - `can_upload_team_demo`;
   - `can_edit_board` (padrão: todos podem desenhar);
   - `can_manage_reviews`.

5. **Nome do time:**
   - 3–32 caracteres, único entre os times ativos (sem distinguir maiúsculas), com filtro de palavras proibidas;
   - TAG opcional de 2–5 caracteres;
   - só o `owner` edita.

   No perfil e no perfil público de cada membro, o nome vem **da associação ao time, por leitura**. Nada é copiado para `player_profiles.team`. Enquanto o usuário estiver em um time, o campo livre `team` fica oculto ou somente leitura no formulário do perfil; ao sair, o campo antigo volta.

6. **Consentimento (LGPD):** ao aceitar um convite, o membro vê o que os colegas e o técnico vão ver:
   - as métricas oficiais, o PRO Score, o DNA e o Arsenal dele;
   - as partidas em que jogou com o time.

   Isso vale **mesmo que o perfil público dele esteja desligado**. Sair do time revoga o acesso na hora. O SteamID nunca é mostrado a colegas.

7. **Saída, posse e dissolução:**
   - um membro sai quando quiser;
   - o dono precisa transferir a posse antes de sair ou dissolver o time;
   - ao dissolver, o time é arquivado: a prancheta e as revisões ficam só para leitura do ex-dono por 30 dias e depois são apagadas.
   - _Pendência de decisão:_ a retenção de 30 dias.
8. **Partida do time** = partida canônica em que **pelo menos 3 membros ativos** estão no **mesmo time da partida**, identificados pelo SteamID64 verificado. Partidas com os 5 recebem o selo "Line-up completa". **[DECISÃO]** O limite de 3 é ajustável.

---

## 4. Arquitetura de dados (migration `T1`, aditiva)

Tabelas novas, todas no `public`, com RLS ligado, sem `anon`:

```sql
teams(
  id uuid pk, name text, name_normalized text unique where status='active',
  tag text null, owner_user_id uuid not null, coach_mode text check in ('dedicated','player'),
  status text check in ('active','archived') default 'active',
  created_at, updated_at, archived_at null
)

team_members(
  id uuid pk, team_id fk teams on delete cascade, user_id uuid not null,
  player_id uuid null fk player_profiles,        -- null para técnico sem perfil de jogo
  role text check in ('owner','player','coach'),
  is_coach boolean default false,                -- para coach_mode='player'
  slot smallint null check 1..5,                 -- ordem do line-up
  game_role_label text null,                     -- IGL/AWP/entry… (rótulo do time)
  permissions jsonb default '{}',                -- can_invite, can_upload_team_demo, …
  consented_at timestamptz not null, joined_at, left_at null,
  unique (team_id, user_id) where left_at is null,
  unique (user_id) where left_at is null         -- 1 time ativo por usuário (MVP)
)

team_invites(
  id uuid pk, team_id fk, invited_by uuid, channel text check in ('public_id','email','link'),
  target_user_id uuid null,                      -- quando por ID público
  target_email_hash text null,                   -- sha256(lower(email)); o e-mail em claro só no envio
  token_hash text not null unique,               -- sha256 do token de 32 bytes; o token nunca é guardado
  intended_role text check in ('player','coach'),
  status text check in ('pending','accepted','declined','revoked','expired'),
  expires_at timestamptz,                        -- 7 dias
  created_at, responded_at
)

team_strats(                                     -- prancheta / livro de estratégias
  id uuid pk, team_id fk, created_by uuid, map text, level text, side text check in ('T','CT','ANY'),
  kind text check in ('default','execute','retake','anti_eco','setup','free'),
  title text ≤120, notes jsonb,                  -- {starter, mandatory_util[], abort, fallback}
  steps jsonb,                                   -- [{label, shapes[]}] ≤ 12 passos; cada passo validado como shapesSchema v2
  source_match_id uuid null, source_round int null, source_tick int null,  -- "replay → prancheta"
  schema_version int, created_at, updated_at, updated_by
)

team_reviews(                                    -- sessões de revisão do time
  id uuid pk, team_id fk, created_by, match_id uuid null, question text ≤200,
  rounds int[] ≤ 30, findings jsonb, actions jsonb (≤ 2 ações), status text, created_at, updated_at
)

team_demo_uploads(                               -- vínculo upload ↔ time (sem tocar em uploads/demo_jobs)
  upload_id uuid pk fk uploads, team_id fk, uploaded_by uuid, created_at
)
```

Funções auxiliares (`SECURITY DEFINER`, `search_path=''`, `REVOKE` de `anon`):

- `is_team_member(_team_id)`;
- `team_role(_team_id)`;
- `team_can(_team_id, _permission)`;
- `my_active_team()`.

RLS:

- **`teams`:** leitura para membros; escrita só via RPC.
- **`team_members`:** leitura para membros do mesmo time; escrita só via RPC.
- **`team_invites`:** leitura para quem convidou ou para o convidado (`target_user_id = auth.uid()`); escrita via RPC.
- **`team_strats` e `team_reviews`:** leitura e escrita para membros, conforme `team_can`; limite de payload por `CHECK` (≤ 256 KB em `steps`).
- **`team_demo_uploads`:** insert só por quem tem `can_upload_team_demo` e é dono do upload.

RPCs transacionais, cada uma com checagem de papel e de limites:

- `create_team`;
- `rename_team` (só o owner);
- `set_coach_mode`;
- `invite_by_public_id`;
- `create_invite_token` (e-mail/link);
- `accept_invite(token | invite_id)`, que exige consentimento explícito;
- `decline_invite`;
- `revoke_invite`;
- `leave_team`;
- `remove_member`;
- `transfer_ownership`;
- `set_member_permissions`;
- `archive_team`.

Todas registram eventos em `notifications`.

**Nada disso toca:** `matches`, `match_metrics`, `match_participants`, `round_*`, `demo_jobs`, `uploads`, `player_dna_snapshots`, `player_score_snapshots`, nem o canônico.

---

## 5. Fluxos

### 5.1 Ativar a função e criar o time

1. Em Perfil → "Time" (ou no menu, quando a função estiver liberada), o usuário clica em **Criar time**.
2. Wizard de 3 passos:
   - Nome e TAG, com checagem de disponibilidade em tempo real;
   - Modo do técnico;
   - Convidar.
3. O criador vira `owner` com a vaga 1.

### 5.2 Convidar

| Canal                         | Como                                                                                                                                                  | Segurança                                                                                                                                                                                            |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **ID público (6 caracteres)** | O dono digita o ID e vê só o avatar e o nick (lookup mínimo). Envia; o convidado recebe uma notificação e aceita na área Time                         | Lookup com limite de taxa; não revela se o perfil é público; recusa quem já está em um time sem dizer de qual                                                                                        |
| **E-mail**                    | Template `team_invite` nos 5 idiomas, via `sendTransactionalEmail`. O link `/team/invite/<token>` leva ao login ou cadastro e depois à tela de aceite | O token tem 32 bytes aleatórios e só o hash é guardado; expira em 7 dias e vale uma vez; limite de 10 convites/dia por time; a resposta é idêntica exista ou não a conta (sem enumeração de e-mails) |
| **WhatsApp**                  | Botão "Convidar pelo WhatsApp" que gera um token de link e abre `https://wa.me/?text=<mensagem + link>`                                               | Mesmo token do link; nenhum número de telefone é guardado                                                                                                                                            |

**Convidado sem conta:**

1. O link leva ao cadastro. O token fica guardado no `sessionStorage`, nunca na URL depois do primeiro carregamento.
2. Depois do onboarding, a tela de aceite aparece.
3. Ao aceitar, o membro entra.

### 5.3 Aceitar

A tela de aceite mostra:

- o time, o dono e os membros;
- **o que será compartilhado** (consentimento);
- uma caixa de confirmação.

O aceite roda no servidor, em uma transação que checa:

- o limite de 5 jogadores ou do técnico;
- se o usuário já está em um time;
- se o token não expirou.

### 5.4 Sair, remover, transferir, dissolver

Todos os casos passam por diálogo de confirmação e geram notificação para os afetados. Ver §3.7.

---

## 6. Área do Time — telas

Rota `src/routes/_authenticated/team.tsx`, com sub-rotas:

- `team.index`;
- `team.roster`;
- `team.matches`;
- `team.maps`;
- `team.rounds`;
- `team.board`;
- `team.review`;
- `team.settings`;
- `team.invite.$token` (esta fora do layout, para funcionar antes do login).

**Navegação:** nova `NavArea` `team` em `src/config/navigation.ts`, **visível só quando `my_active_team()` não é nulo ou há convite pendente**. É o "menu que surge". No celular, a barra inferior hoje tem as áreas principais; o Time entra como 6º ícone só para quem tem time. **[DECISÃO]** A alternativa é agrupar Time dentro de "Coach", mas não recomendo.

| Seção                   | Conteúdo                                                                                                                                                                                                                                                                                                                 | Fonte dos dados                                                                        |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------- |
| **Visão geral**         | Cabeçalho do time (nome, TAG, técnico, forma recente V/D); 5 cards de line-up (avatar, função, PRO Score, 3 métricas-chave, estado do dado); últimas partidas do time; 3 destaques (melhor mapa, pior conversão, próxima ação da última revisão)                                                                         | Overview de cada membro (lista branca) + `cs2.team-analytics.v1`                       |
| **Elenco e comparação** | Tabela de comparação em faixas (ADR, KAST, rating, HS%, opening, trade, clutch, utilitária, flash assist), com melhor e pior marcados e filtro por mapa e lado; radar oficial do DNA **por membro, lado a lado** (mesmo componente, sem um radar novo); Arsenal resumido                                                 | `loadPlayerOverview` + snapshots do DNA + `pro-score-v1` + `arsenal-v1`, sem recálculo |
| **Partidas do time**    | Lista das partidas do time (§3.8) com placar, mapa, selo "line-up completa", quem enviou; ao abrir, mostra o placar dos 10 com o time destacado                                                                                                                                                                          | Canônico (leitura no servidor, condicionada ao time)                                   |
| **Mapas**               | Pool de mapas: win rate, CT × TR, pistolas, rounds jogados, amostra; mapa de calor de presença e detonações do time (contratos do VGL 7.0 aplicados aos 5)                                                                                                                                                               | `cs2.team-analytics.v1` + `movement`/`detonations`                                     |
| **Rounds e situações**  | Pistol, conversão de eco/force/anti-eco, taxa de plant, vitória pós-plant, retake, conversão de vantagem numérica (5v4 e 4v5), trade do time, opening → round ganho, clutches por situação                                                                                                                               | `cs2.team-analytics.v1`                                                                |
| **Prancheta**           | Radar com níveis; tokens T1–T5/CT1–CT5 com o nick dos membros; utilitária (smoke, flash, molotov, HE); setas, linhas, texto; **passos** (timeline da execução); notas estruturadas (quem inicia, utilitária obrigatória, abortar, plano B); biblioteca por mapa, lado e tipo; "abrir do replay" (o round vira prancheta) | `team_strats`                                                                          |
| **Revisão**             | "Onde o time errou e onde acertou": achados por regra (§8.3) com link para o replay no tick; o técnico cria a sessão (pergunta + rounds) e registra 1–2 ações que aparecem na Visão geral até a próxima revisão                                                                                                          | `team_reviews` + `cs2.team-analytics.v1`                                               |
| **Configurações**       | Nome e TAG (só o dono), modo do técnico, permissões por membro, convites pendentes, transferir posse, sair, dissolver                                                                                                                                                                                                    | RPCs da §4                                                                             |

Estados obrigatórios em todas as seções: carregando, vazio ("o time ainda não tem partidas juntas"), parcial, amostra insuficiente, erro. Estados de dado: OBSERVED / PARTIAL / NOT_OBSERVED / NOT_MEASURED / UNAVAILABLE / INSUFFICIENT_SAMPLE / UNKNOWN. **NULL ≠ ZERO.**

---

## 7. Leitura dos dados dos colegas (sem mudar o pipeline)

- Server functions novas em `src/lib/team/*.functions.ts` (`createServerFn` + `requireSupabaseAuth` + zod).
- Cada função:
  1. confirma a associação com `is_team_member` usando o cliente do usuário;
  2. só então lê, com o cliente admin **no servidor** (igual ao perfil público), os dados dos membros ativos;
  3. devolve **saída em lista branca**: sem e-mail, sem SteamID, sem IDs internos de outros usuários (cada membro é exposto por `member_id` do time).
- A identificação dos membros nas partidas usa o SteamID64 verificado **só no servidor**, cruzado com `match_participants.steam_id64`.
- Partidas visíveis ao time = partidas canônicas em que:
  - há ≥ 3 membros no mesmo `team` da partida;
  - **e** pelo menos um membro ativo tem acesso a elas (`owns_canonical_match` do ponto de vista de algum membro: ele enviou ou está vinculado).

  Assim o time nunca vê uma partida que nenhum membro trouxe para a plataforma.

- **Cache:** React Query no cliente; o agregado do time pode ser recalculado sob demanda. Nenhuma tabela de cache no MVP.

---

## 8. Métricas de time — contrato `cs2.team-analytics.v1`

Módulo puro `src/lib/team/teamAnalytics.ts`, com testes, a partir de `match_rounds`, `round_players`, `round_events` e `match_participants` das partidas do time.

**Não altera nem substitui nenhuma métrica individual.** É uma camada nova de nível de time, rotulada como tal. A partir de ~20 rounds por situação, o número aparece; abaixo disso, `INSUFFICIENT_SAMPLE`.

### 8.1 Por mapa e lado

- Rounds ganhos e jogados por lado (o lado do time vem de `round_players.side` dos membros).
- Pistolas: rounds 1 e 13 em MR12. **[HIPÓTESE]** Validar com `match_rounds` em partidas com prorrogação.

### 8.2 Situações

| Métrica                      | Definição                                                                       | Dados                                                        |
| ---------------------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| Opening do time              | % de rounds em que o primeiro kill foi do time                                  | `round_players.opening_kill/opening_death`                   |
| Opening → round              | % de rounds ganhos dado o opening do time / dado o opening sofrido              | idem + `match_rounds.winner_team`                            |
| Mortes de abertura sem trade | % de opening deaths do time sem trade na janela de 5 s (`TRADE_WINDOW_SECONDS`) | `round_players.traded`                                       |
| Trade do time                | trades feitos ÷ mortes de membros passíveis de trade                            | `round_players.trade_kill/traded`                            |
| Taxa de plant (TR)           | rounds TR com plant ÷ rounds TR                                                 | `match_rounds.bomb_planted`                                  |
| Pós-plant (TR)               | vitórias ÷ plants                                                               | idem + vencedor                                              |
| Retake/hold (CT)             | rounds CT com plant adversário vencidos ÷ rounds CT com plant                   | idem                                                         |
| Conversão 5v4 / 4v5          | vitória após o primeiro kill a favor / contra                                   | sequência de kills de `round_events`                         |
| Economia                     | conversão por tipo de compra do time (eco/force/full)                           | `cs2.economy.v1` existente + `round_players.equipment_value` |
| Clutch                       | situações 1vN dos membros e vitórias                                            | sequência de kills + sobreviventes                           |

### 8.3 "Onde errou / onde acertou" (regras determinísticas, nunca IA livre)

Cada achado traz evidência (rounds e ticks), amostra e link para o replay.

- **Erros:**
  - rounds perdidos em 5v4;
  - entradas sem trade (repetidas por jogador ou posição);
  - plants perdidos;
  - eco perdida com dano baixo;
  - retakes perdidos com vantagem.
- **Acertos:**
  - conversões em 4v5;
  - anti-eco limpos;
  - retakes ganhos;
  - padrão de trade consistente.

Ordenados por impacto (rounds afetados).

---

## 9. "Uma demo alimenta os 5 perfis" — opções e gate

**Situação atual [FATO]:** a demo enviada por A gera o canônico (10 jogadores) e a projeção só de A. Os outros 4 só ganham `match_metrics`, DNA e o lugar na lista de partidas deles se eles mesmos enviarem a mesma demo (o canônico deduplica e projeta para cada um). Isso já funciona hoje e não precisa de mudança: é a opção D, abaixo.

| Opção                                                          | O que muda                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Custo e risco                                                                                                                                                                                                     | Perfis individuais alimentados? |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| **A — Distribuição dentro do job (recomendada se autorizada)** | Bloco aditivo em `processJob` (`jobs.server.ts`, depois da projeção de quem enviou), só quando o upload está em `team_demo_uploads`. Para cada membro ativo com Steam verificado presente na demo e no mesmo time da partida: `computeMetrics` + `extractFeatures` + `persist_demo_projection(player_id=membro, _job_result=null)` + vínculo do participante (`internal_player_id`) por uma RPC nova e estreita `link_team_participant`, que grava só esse campo e só por SteamID verificado + snapshot do DNA do membro. | Parser roda 1 vez. Toca a etapa de projeção da ingestão e um fato de identidade canônico: **viola a regra atual sem autorização específica**. Precisa repetir os testes de fila e recuperação (R11) e de contrato | Sim                             |
| **B — Jobs derivados por membro**                              | Para cada membro, um `demo_jobs` derivado sobre o mesmo arquivo, com `declared_participant_key` resolvido pelo SteamID; o pipeline roda normalmente para cada um                                                                                                                                                                                                                                                                                                                                                          | Parser roda até 5×; mexe na fila e na retenção (o arquivo precisa existir até o último job); também precisa de autorização                                                                                        | Sim                             |
| **C — Só área do time**                                        | Nada no pipeline. A demo do time alimenta a área do time (§7–8) e o perfil de quem enviou                                                                                                                                                                                                                                                                                                                                                                                                                                 | Zero risco no motor                                                                                                                                                                                               | Não (só quem enviou)            |
| **D — Cada membro "reivindica"**                               | Botão na Partida do time: "Adicionar esta partida ao meu perfil", que reusa o envio do mesmo arquivo pelo próprio membro (o caminho atual de dedupe)                                                                                                                                                                                                                                                                                                                                                                      | Sem mudança no motor; precisa do arquivo da demo ainda retido, ou que o membro tenha o arquivo                                                                                                                    | Sim, um a um                    |

**Recomendação:**

1. Entregar C + D sem gate.
2. Implementar A só depois do **Gate G3** (autorização sua por escrito, nomeando "mudança aditiva na projeção da ingestão para o Time").

A opção A é **atrás de flag** (`TEAM_FANOUT_ENABLED`, desligada por padrão) e tem as seguintes regras:

- idempotente por `(match_id, player_id)`;
- falha de um membro não derruba o job nem os outros membros;
- cada membro deu consentimento no aceite;
- regra "um membro só é projetado se o SteamID verificado dele estiver na demo e no mesmo time de quem enviou";
- nunca por nick automaticamente.

Também deve ser verificado na implementação **[HIPÓTESE]**: `loadPlayerOverview` monta a lista de partidas também a partir de `demo_jobs.user_id`. Na opção A, o colega não tem um `demo_jobs` próprio, então pode ser preciso ajustar a leitura do overview para incluir partidas vinculadas por participante, mudança de leitura fora do pipeline. Isso será medido antes de qualquer código.

---

## 10. Prancheta tática do time

- **`shapesSchema v2`** (`src/lib/annotations/shapes.ts`, aditivo, mantendo a v1):
  - novas ferramentas `token` (T1–T5/CT1–CT5 com o rótulo do membro), `smoke`, `flash`, `molotov`, `he` (ícones), `bomb`, `arrow-curved`;
  - limite de 200 formas por passo e de 12 passos.
- **Componente `TeamBoard`:** reusa a sobreposição SVG do `TacticalDrawing` (mesmo `viewBox` do radar) e adiciona:
  - paleta lateral;
  - timeline de passos;
  - camadas (desenho, tokens, utilitária, notas);
  - nível superior/inferior;
  - modo leitura;
  - exportar PNG;
  - atalhos de teclado;
  - toque (pointer events) no celular/tablet.
- **Biblioteca:** filtros por mapa, lado e tipo; duplicar; histórico "editado por / quando".
- **Replay → prancheta:** no replay do VGL 7.0, botão "Levar para a prancheta do time", que cria uma estratégia com as posições observadas dos membros naquele tick (dados de trajetória já existentes).
- **Colaboração:** no MVP, salvar com controle de versão otimista (`updated_at`) e aviso "fulano editou". A v2 terá o Supabase Realtime (presença e cursores), avaliado depois.
- **Lineups:** fora do escopo, mesmo motivo do VGL 7.0 (conteúdo curado).

---

## 11. Design (VGLX / CS2)

- **Tokens:** reaproveitar os existentes (`--side-ct`, `--side-t`, `--primary`, `--destructive`, HUD kit em `src/components/cs2/HudKit.tsx`). Sem cores novas fora do sistema.
- **Line-up:** cards verticais estilo transmissão; vaga vazia com o botão "+ Convidar"; técnico em card separado com o selo "COACH".
- **Comparação:** faixas horizontais por métrica, com valor e barra; melhor (primary) e pior (destructive) marcados; tooltip com amostra; ordenação por coluna.
- **Mapas:** grade de cartões de mapa com a imagem do radar, win rate e CT/TR em barra dividida.
- **Prancheta:** mapa dominante (padrão do replay do VGL 7.0); ferramentas à esquerda; passos embaixo; notas à direita.
- **Microinterações:** contadores animados; respeitar `prefers-reduced-motion`.
- **Regras já adotadas:** texto ≥ 12 px; sem overflow horizontal; alvos de toque ≥ 40 px; contraste AA.

---

## 12. Segurança e privacidade

- **Validação:** todas as entradas com zod (UUIDs, tamanhos, enums); payloads limitados; limite de taxa no lookup por ID, nos convites e no aceite.
- **Leituras de colegas:** só no servidor, depois da checagem de associação; saída em lista branca. Testes de **IDOR**:
  - usuário de fora do time tenta ler o time, as estratégias e os membros;
  - membro tenta renomear sem ser o dono;
  - membro removido tenta ler.
- **Tokens:** só o hash fica no banco, com expiração e uso único.
- **E-mail:** sem enumeração; o e-mail em claro não é guardado (só o hash para deduplicar).
- **Sigilo:** nenhum SteamID, e-mail ou ID interno de outro usuário no bundle ou nas respostas. Sem service role no frontend.
- **Saída do time:** revogação imediata do acesso.
- **Auditoria:** eventos de time em `notifications` (convite, entrada, saída, renomear, transferir).

---

## 13. i18n, acessibilidade, celular e PWA

- **i18n:** módulo `src/i18n/locales/team/{pt-BR,en,es,fr,pt-PT}.ts` + teste de paridade (chaves, não vazias, mesmos placeholders). Template de e-mail `team_invite` nos 5 idiomas.
- **Acessibilidade:** a prancheta tem alternativa textual (lista de passos e notas); tokens com `aria-label`; foco visível.
- **Celular:** prancheta com pinça e zoom; barra de ferramentas recolhível; comparação em cards empilhados.
- **PWA:** sem mudanças no service worker; o link de convite deve abrir no PWA quando instalado (validar).

---

## 14. Fases e PRs (execução contínua)

Cada PR passa por CI verde (Main required gates), merge via REST, deploy no Lovable, verificação do bundle e validação em produção.

| Fase | PR                                   | Conteúdo                                                                                                                                                                                | Critério de aceite                                                                                                                        |
| ---- | ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| T0   | docs                                 | Este plano em `docs/team/TEAM_IMPLEMENTATION_PLAN.md` + `TEAM_DATA_GOVERNANCE.md` + checkpoint                                                                                          | Docs mergeados                                                                                                                            |
| T1   | migration (**Gate G1**)              | Tabelas, funções, RLS e RPCs da §4                                                                                                                                                      | RLS ligado; `anon` sem grants; sonda de IDOR em bloco DO (como no VGL 7.0); registro da migration                                         |
| T2   | backend                              | `src/lib/team/*.functions.ts` (criar, convidar, aceitar, sair, permissões), template `team_invite` (**Gate G2**: texto), notificações                                                   | Testes unitários das regras (limite de 5+1, 1 time por usuário, token expirado, sem enumeração)                                           |
| T3   | UI base                              | Área `team` na navegação (condicional), wizard, line-up, convites (ID, e-mail, WhatsApp), aceite com consentimento, Configurações, nome do time no perfil e no perfil público (leitura) | E2E em produção com 2+ contas (**Gate G4**)                                                                                               |
| T4   | analytics                            | `cs2.team-analytics.v1` puro + testes com fixtures; Visão geral, Comparação, Partidas, Mapas, Rounds                                                                                    | Números conferidos à mão em 1 partida real; estados de amostra                                                                            |
| T5   | prancheta                            | `shapesSchema v2`, `TeamBoard`, `team_strats`, biblioteca, passos, notas, replay → prancheta                                                                                            | Salvar, abrir, editar e excluir por 2 membros; conflito de versão avisado                                                                 |
| T6   | revisão                              | Achados determinísticos (§8.3), sessões de revisão, ações na Visão geral                                                                                                                | Achados com link para o tick certo                                                                                                        |
| T7   | envio do time                        | Upload marcado "do time" (`team_demo_uploads`), permissão `can_upload_team_demo`, opção D ("adicionar ao meu perfil")                                                                   | Envio pelo time aparece na área do time; nada muda no pipeline                                                                            |
| T8   | distribuição (**Gate G3**, opcional) | Opção A atrás de flag; RPC `link_team_participant`; ajuste de leitura do overview se necessário                                                                                         | 1 demo → métricas, DNA e lista para todos os membros verificados; testes R11 verdes; motor e parser inalterados (versão do Railway igual) |
| T9   | fechamento                           | i18n completo, a11y, celular e PWA, validação final em produção, `TEAM_FINAL_VALIDATION.md`, checkpoint central                                                                         | Relatório A–F + "RESUMO PARA PRÓXIMA SESSÃO"                                                                                              |

Estimativa: 9–10 PRs. T1–T7 não dependem de mexer no motor. O T8 é isolado e pode ser pulado.

---

## 15. Testes

- **Unitários (vitest):**
  - regras de associação e limites;
  - tokens;
  - `teamAnalytics` com fixtures sintéticas e casos de borda (prorrogação, round sem plant, NULL ≠ 0);
  - `shapesSchema v2`;
  - achados determinísticos;
  - teste de fonte: "nenhuma função de time importa o service role no cliente";
  - paridade i18n.
- **SQL:** sondas de RLS e IDOR em bloco DO com rollback (padrão do VGL 7.0).
- **Integração:** suite existente inteira. Hoje só falha `uploadLifecycleConcurrency` (precisa de PostgreSQL descartável; falha também na `main`). Se T8 for feito: testes de fila, recuperação e contrato do pipeline.
- **Produção:** fluxo completo com contas de teste (**Gate G4**); desktop e celular; 5 idiomas; console sem erros; assinaturas md5 de `player_dna_snapshots`, `matches` e `match_metrics` antes e depois (iguais, exceto no T8, onde só podem crescer as linhas dos membros).

---

## 16. Autorizações necessárias (para eu executar sem parar)

| Gate   | O que você autoriza                                                                                                                                                            | Quando                                     |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------ |
| **G1** | Aplicar as migrations aditivas da função Time no Lovable Cloud (tabelas novas, funções, RLS)                                                                                   | Antes do T1                                |
| **G2** | Texto do e-mail de convite (eu redijo nos 5 idiomas e você aprova) e o uso do remetente transacional atual                                                                     | Antes do T2                                |
| **G3** | (Opcional) Mudança **aditiva** na etapa de projeção da ingestão + RPC `link_team_participant` para a opção A                                                                   | Antes do T8                                |
| **G4** | Contas de teste: 2 a 6 contas para validar convite, aceite e comparação. Eu não crio contas nem digito senhas; preciso que você crie ou indique as contas e faça o login nelas | Antes da validação do T3                   |
| **G5** | Decisões de produto marcadas **[DECISÃO]**: mínimo de 3 membros para "partida do time", 1 time por usuário, retenção de 30 dias após dissolver, Time como 6º ícone no celular  | Antes do T1 (podem ser aceitas como estão) |

---

## 17. Riscos e limitações

- **Amostra:** times novos terão poucas partidas juntos; a maioria das métricas começa em INSUFFICIENT_SAMPLE. Mitigação: mostrar a contagem de rounds e o "faltam N rounds".
- **Steam não verificado:** membros sem OpenID não são identificados nas demos. Mitigação: CTA "Verificar Steam" no card do membro.
- **Retenção de demos:** a opção D depende de o arquivo ainda estar retido (`demo_jobs.retain_until`). Fora disso, o membro precisa reenviar o arquivo.
- **Nick:** não será usado como prova automática (§3, §9).
- **Coach (IA):** integrar o contexto do time ao AI Coach exige mudar o prompt principal, o que **não** está no escopo sem autorização própria.
- **Realtime:** a colaboração ao vivo na prancheta fica para a v2.
- **Base pequena em produção** (5 perfis): a validação em produção depende do G4.

## 18. O que NÃO muda

- Parser Python, demoparser2, Rust/WASM, worker, child do parser, filas, atestação, retenção de demos.
- Railway e as variáveis dele.
- Canonical Match Engine e contratos canônicos (exceto, só com G3, a gravação estreita de `internal_player_id` do membro).
- `pro-score-v1`, DNA (dimensões, pesos, snapshots, radar oficial), `arsenal-v1`.
- Prompt principal do Coach e configuração do OpenRouter.
- Menus e abas existentes do Match Room.

## 19. Fontes

- Guild Order, Demo Review Workflow — https://guildorder.com/games/csgo/wiki/demo-review-workflow
- iTechGuides, How to review CS2 demos to improve team play — https://www.itechguides.com/how-to-review-counter-strike-2-demos-to-improve-team-play/
- ProStack CS2 Strategy Builder — https://cs-prostack-project.vercel.app/strategy-builder
- csdb.gg CS2 Tactical Board — https://csdb.gg/tactical-board/
- CS2 Playbook (prcnt89) — https://prcnt89.github.io/cs2playbook
- RoundIQ — https://roundiq.gg/
- ValoPlant (Overwolf) — https://www.overwolf.com/app/valoplant
- Vodon (r/LearnCSGO) — https://lr.in.psf.lt/r/LearnCSGO/comments/wknihc/introducing_my_free_open_source_vod_review_tool
- bo3.gg Team Stats Comparison — https://bo3.gg/tools/compare/teams?slugs=calm
- Leetify 2025 Recap (exemplo de opening duels e clutch) — https://leetify.com/2025/76561198038359682
- Team book de métricas (plant, pós-plant, retake) — https://cs2team.66-181-45-33.sslip.io/book
- MercoPress, map statistics in CS2 — https://en.mercopress.com/2026/10/20/the-role-of-map-statistics-in-cs2-match-analysis-guide
- Profilerr, How to analyze CS2 stats — https://profilerr.net/how-to-analyze-cs2-stats-for-winning/
- bo3.gg, The IGL crisis in CS — https://bo3.gg/articles/the-igl-crisis-in-cs-whats-going-on-in-cs2-and-beyond
- Apresentação sobre técnicos de CS2 e visualização — https://docs.google.com/presentation/d/1k-tJeThoMBOb9M4axHQIrCZ-InP2bgXinLbDF2BNOdU/htmlpresent
- Refrag, How to view CS2 demos online — https://refrag.gg/blog/how-to-view-cs2-demos-online/
- Dribbble: jonathanpprieto (LOL Team Dashboard, CSGO Team Overview, Veto Tool) — https://dribbble.com/jonathanpprieto ; Esportsium Team Profile — https://dribbble.com/dsukhomlin ; Twire — https://dribbble.com/shots/16032655-Twire-esports-insights ; PlayVS — https://dribbble.com/shots/17372146-PlayVS
