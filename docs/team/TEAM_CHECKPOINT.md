# CS2 PRO TIMES — Checkpoint

Missão: "MISSÃO MESTRA — CS2 PRO TIMES + TEAM FINDER" (2026-12-08). Plano: `TEAM_IMPLEMENTATION_PLAN.md` (v2). Governança: `TEAM_DATA_GOVERNANCE.md`.

## Estado

| Item                          | Valor                                                                                                                                                                                                                       |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Fase atual                    | hardening e prontidão de produção concluídos (#541–#545) — `TEAM_HARDENING_REPORT.md`                                                                                                                                       |
| Base auditada                 | `main` após #539; Railway inalterado; parser inalterado                                                                                                                                                                     |
| Próxima ação                  | acompanhar a primeira demo de equipe elegível (`TEAM_G3_ACTIVATION.md` §8)                                                                                                                                                  |
| Migrations de Times aplicadas | 14 de T1–T15 + `20261209040000` (autodecisão), `20261209050000` (vínculo prancheta), `20261209060000` (G3 SteamID verificado); todas registradas, RLS, sem anon, harness SQL OK                                             |
| Flags                         | `TEAM_FANOUT_ENABLED=1` **habilitada em produção** (Lovable Cloud → Secrets, 2026-12-09; confirmada pelo servidor publicado em Admin → Gestão de Times → Demos do time (G3)); aguardando a primeira demo de equipe elegível |

## Fases

| Fase                         | Estado                     | PRs  | Migration                      | Deploy     | Validação em produção                                                                                                          |
| ---------------------------- | -------------------------- | ---- | ------------------------------ | ---------- | ------------------------------------------------------------------------------------------------------------------------------ |
| T0 plano                     | validado                   | #522 | —                              | 678b516b   | plano v2 publicado                                                                                                             |
| T1 fundação e ativação       | validado                   | #523 | 20261208100000                 | 678b516b   | pedido→aprovação→time criado; e-mail pt-BR aceito                                                                              |
| T2 convites                  | validado                   | #524 | 20261208120000                 | f41165de   | convite por ID aceito por gamepro; link pendente                                                                               |
| T3 interface Times           | validado                   | #526 | —                              | b8d42b0c   | nav, mobile 5 ícones, tutorial obrigatório, permissão delegada                                                                 |
| T4 perfil público            | validado                   | #527 | 20261208140000                 | d2ed4b59   | /t/zabumba-test-squad público; stats UNAVAILABLE                                                                               |
| T5 Team Finder               | publicado e validado       | #529 | 20261208160000                 | 2026-12-08 | anúncio → candidatura de br → aceite → convite com consentimento → titular; e-mails de convite nos 5 idiomas recebidos         |
| T6 Player Finder             | publicado e validado       | #530 | 20261208180000, 20261208190000 | 2026-12-08 | LFT de pt@ listado, afinidade 94% conferida à mão, shortlist, tryout aprovado → convite + 2 notificações                       |
| T7 administração             | publicado e validado       | #531 | 20261208200000                 | 2026-12-08 | expurgo automático às 19:23 UTC; impressões digitais canônicas idênticas antes/depois; rota de mídia 200                       |
| T9 upload e partidas do time | publicado e validado       | #532 | 20261208210000                 | 2026-12-08 | página, tutorial, detecção (0 — nenhum membro com Steam), preferência do dono ida e volta                                      |
| T10 G3 distribuição          | publicado (flag desligada) | #533 | 20261208220000                 | 2026-12-08 | prova com dados simulados (harness SQL + fixture TS): posse, idempotência, métricas por participante, DNA intacto              |
| T8 analytics e MVP           | publicado e validado       | #534 | 20261208230000                 | 2026-12-08 | página no ar com estado vazio; MVP sem alterar o CS2 PRO Score individual, sem score de time                                   |
| T11 Tactical Lab             | publicado e validado       | #535 | 20261209000000                 | 2026-12-08 | 2 usuários em 2 navegadores, presença, cursores, seq 1–7, conflito rejeitado                                                   |
| T12 revisão e playbook       | publicado e validado       | #536 | 20261209010000                 | 2026-12-08 | prod: sessão aberta, limite de 2 ações, concluir; favoritar e duplicar prancheta (5 formas vivas copiadas, lápide não copiada) |
| T13 Team Coach               | publicado e validado       | #537 | 20261209020000                 | 2026-12-08 | prod: resposta via OpenRouter só com dados do time, em pt-BR e fr; cita evidência e marca amostra pequena como hipótese        |
| T14 adversários              | publicado e validado       | #538 | 20261209030000                 | 2026-12-08 | prod: cadastro, relatório vazio sem partidas do time (correto), 5 idiomas                                                      |
| T15 calendário               | publicado e validado       | #538 | 20261209030000                 | 2026-12-08 | prod: evento criado, horário no fuso e formato de cada idioma                                                                  |
| T16 tutoriais e acabamento   | publicado                  | #539 | —                              | 2026-12-08 | 702 chaves × 5 idiomas sem lacunas; 14 tutoriais; Team Coach com markdown seguro; atalhos das áreas em /team                   |
| T17 validação final          | concluída                  | #540 | —                              | 2026-12-09 | 140/140 (5 idiomas × desktop 1280/mobile 375 × 14 páginas); `TEAM_FINAL_VALIDATION.md`                                         |

## Ações que NÃO devem ser repetidas

- Migrations `20261208100000` e `20261208120000` (aplicadas e registradas).
- Merges #522, #523, #524. Deploys `678b516b`, `f41165de`.
- Time de teste "Zabumba Test Squad" (`/t/zabumba-test-squad`, dono zabumba10, membro gamepro) já existe e está público: não recriar.
- Merges #525–#528; deploys `b8d42b0c`, `d2ed4b59`; migration `20261208140000`.
- Migration `20261208200000` (T7 retenção: status `purged`, fila de mídia, `team_retention_run`, jobs `team-retention` :23 e `team-retention-media` :29) aplicada e registrada: não reaplicar.
- Time descartável `retencao-teste-qa` (dono es@, candidatura de fr@) criado pelos RPCs, dissolvido e com `purge_after` recuado para simular os 30 dias: é o teste do expurgo automático. Não recriar.
- Impressões digitais antes do expurgo (2026-12-08 18:39 UTC): player_dna_snapshots 47 `13e42869…`, matches 25 `c8601f88…`, match_metrics 26 `f7277a29…`, match_participants 250 `c9938967…`, player_profiles 10 `5bdef33a…`.
- Migration `20261208190000` (T6b: resultado do tryout + correção do vínculo de convite pendente no aceite de candidatura) aplicada e registrada: não reaplicar.
- Migration `20261208180000` (T6) aplicada e registrada antes do merge: não reaplicar.
- Migration `20261208160000` (T5) aplicada e registrada em produção antes do merge do #529: não reaplicar.

## Pendências e limitações conhecidas

- O r/RecruitCS não pôde ser consultado (o site bloqueou o acesso desta sessão).
- Realtime: a publicação `supabase_realtime` não tem tabelas. Broadcast e Presence precisam de teste real no início do T11.
- G3 em produção: depende de contas de teste com Steam verificado (a verificar no T10).
- Contas de teste por idioma informadas pelo dono (br/en/es/fr/pt @gamepro.gg). Claude não digita senhas: o login em cada uma precisa do cartão de login (o dono digita) ou de sessões já abertas.
- O navegador embutido não renderiza com a janela do Claude minimizada; o Chrome fica lento em segundo plano.

- Corrigido no T6: seleções rápidas de chips (funções, dias, mapas) podiam se sobrescrever nos editores; agora usam atualização funcional de estado.
- Contas de teste: todas com idioma pt-BR e perfil privado no início; cada conta precisa trocar o idioma (en/es/fr/pt-PT) para validar e-mails por idioma.
- T6 alinhado ao plano §6.6–6.7: pesos da afinidade 35/20/20/15/10 (função, nível, disponibilidade, idioma, mapas), ✓/~/✗ com motivo factual e "não informado"; tryout com função avaliada e resultado (aprovar gera convite, não mexe no elenco); comparação de até 4. A tabela de favoritos se chama `team_player_favorites` (o plano dizia `team_candidate_favorites`; só o nome muda).
- E-mails de convite por e-mail enviados nos 5 idiomas (en, es, fr, pt-PT, pt-BR) em 2026-12-08 18:25–18:26 UTC: os 5 com status `accepted` no provedor Hostinger e assunto no idioma certo. Falta a confirmação de recebimento nas caixas de entrada (pedida ao dono).
- **Retenção validada (ponto 4):** time descartável `retencao-teste-qa` expurgado automaticamente pelo job às 19:23:00 UTC (status `succeeded`): candidatura, vínculo e anúncio apagados; histórico (2) e auditoria (4, incluindo `team_purged`) mantidos e anonimizados; lápide `purged-507e08237160`. Depois do expurgo: player_dna_snapshots 47 `13e42869…`, matches 25 `c8601f88…`, match_metrics 26 `f7277a29…`, match_participants 250 `c9938967…`, player_profiles 10 `5bdef33a…` — **idênticos** aos de antes.
- **Fluxos de upload congelados** (`uploadProtectedFlows.test.tsx`, decisão do dono de 2026-11-26): `DemoIngestPanel.tsx` e `pipeline/client.ts` não podem mudar sem autorização explícita. Por isso a marca de "demo do time" é feita no servidor (hook pós-projeção em `jobs.server.ts`) e controlada pela preferência do membro `upload_as_team` (padrão ligado; só dono e quem tem `upload_demo`).
- **Dados reais de lado:** nas partidas recentes, `match_participants.team` está vazio; o lado vem de `round_players.side` por rodada (troca no intervalo). A detecção usa o lado da primeira rodada de cada participante; sem lado, não conta.
- E-mails: en/es/pt-PT entregues (atrasos de 3–18 min entre servidores); fr/br pendentes. Devolução vista em support@ para teste@gamepro.academy (e-mail do T1): `450 4.7.1 too many messages` — limite de volume no servidor de destino. O app registra "accepted" e não recebe as devoluções (lacuna de infraestrutura de e-mail).
- Polimento pendente do T6: jogador sem apelido aparece como "—"; comparação de até 4 não exercida em produção (só 1 jogador LFT).
- **G3 (T10) — prova com dados simulados** (as contas reais não têm SteamID nem demos suficientes):
  - SQL (`80_t10_fanout.sql`): B e C projetados com as próprias métricas; D (outro lado), F1 (opt-out), forasteiro, o próprio enviador e chave de participante errada são recusados com motivo; reexecução = `already_present` sem duplicar; `matches` intacto (posse do enviador); métricas do enviador e linhas de DNA com md5 idêntico; participante já reivindicado por outro jogador nunca é sobrescrito; registro por membro visível só ao time.
  - TS (`teamT10.test.ts`) com a partida canônica sintética do pipeline: cada colega recebe `computeMetrics(match, chave dele)` (diferente das do enviador); exclusões da admissão v3 aplicadas igual; falha de um membro isolada e registrada; flag desligada por padrão.
  - Ligar a flag em produção só depois de validação com contas reais com Steam vinculado (pendente de dados).
- T8 (parte 1): visão geral, jogadores (métricas oficiais + CS2 PRO Score individual sem ajuste), MVP por partida persistido, evolução 5/10/20, escalações (formação anterior rotulada) e duplas como associação observada com amostra. Química detalhada por `round_events` (trade/flash por dupla) fica para a parte 2.
- T11: canal privado `team-board:<id>` autorizado por RLS em `realtime.messages`; operações confirmadas pelo servidor e transmitidas por `realtime.send`; fallback automático por polling. Doc `docs/team/TEAM_TACTICAL_COLLABORATION.md`.
- **E-mails nos 5 idiomas: confirmados pelo dono** (en, es, pt-PT, fr, br chegaram, no idioma certo). Os atrasos (3 min a horas) são entre servidores (limite de volume no destino), não do app.
- **Prancheta (ponto 6) validada em produção, 2026-12-08:** dono zabumba10 no Chrome e jogador1 (br@) no navegador embutido, no mesmo board `62648f0f…`.
  - Os dois em modo "Ao vivo", com presença mútua.
  - Desenharam ao mesmo tempo: 3 + 3 formas, seq 1–6 com autores alternados no log.
  - Estado idêntico nos dois navegadores e no banco.
  - O cursor do jogador1 apareceu ao vivo no Chrome.
  - Conflito real: o dono arrastava uma smoke enquanto o jogador1 a apagava. O servidor rejeitou a edição (`DELETED`), o dono viu o aviso e os dois terminaram em seq 7 com 5 formas.
  - Observação: no primeiro carregamento do Chrome o canal demorou mais de 6 s e ficou no modo reserva (sincronizando por polling). Ao recarregar entrou ao vivo.
- Mídia do expurgo: o agendador chamou a rota às 19:29 UTC e recebeu `200 {"ok":true,...}`, autenticado com o segredo nativo. Ainda não houve arquivo real na fila (o time de teste não tinha logo).
- T12: achados determinísticos `cs2.team-findings.v1` a partir de `round_events` (ordem dos abates, plant) + lado por rodada. Em produção `round_players` não traz abertura/trade/compra/sobrevivência, e nem kills por rodada, por isso o MVP usa NULL nesse componente (peso redistribuído). Eco/anti-eco aparecem como indisponíveis, nunca estimados. Sessões com no máximo 2 ações abertas (regra no banco). Playbook com favoritas por usuário, duplicar (log novo), arquivar, filtros e modo apresentação (teclado/toque). `link_team_board` só aceita partidas do próprio time (UI de vínculo pendente).
- T11: o canal ao vivo tenta de novo a cada 20 s enquanto estiver no modo reserva.
- T6: jogador LFT sem apelido aparece como "Jogador <ID público>".
- T13: prompt próprio `team-coach-v1` (`src/lib/team/coach/*`), contexto só de agregados do time (estatísticas, achados, ações abertas, títulos do playbook), sem histórico privado de membros; OpenRouter sem fallback (`AI_FALLBACK_PROVIDER` forçado a `none` na chamada); limite de 20 perguntas/hora por time no banco; o log de uso entra no expurgo de 30 dias.
- T14: relatório `cs2.team-opponent-report.v1` só de partidas canônicas do próprio time ligadas pelo dono/técnico (sem fontes externas); "observado (N partidas)" e amostra pequena abaixo de 3; economia e posições recorrentes indisponíveis (não estão nas rodadas canônicas). T15: calendário (treino, partida oficial, revisão, tryout), escrita só dono/técnico, janela de 180 dias. Ambos entram no expurgo de 30 dias.

## Hardening (2026-12-09)

- #541 modo jogador e menu dinâmico; #542 vínculo prancheta e química por dupla; #543 G3 verificado, área de jogador antes da ativação (decisão do dono), auditoria de e-mails; #544 configurações antes da ativação; #545 relatório.
- Validado em produção com es@ (pedido → aprovação do ia@ → criação → logo real → dissolução → expurgo do arquivo pelo job das 05:29, impressões digitais canônicas idênticas). Detalhes em `TEAM_HARDENING_REPORT.md`.
- **Não repetir:** equipe descartável `equipo-qa-hardening` já expurgada (`purged-6acdf3b87030`); migrations 20261209040000/050000/060000 já aplicadas.

## G3 habilitado (2026-12-09)

- Decisão do dono: habilitar sem exigir demos reais antes. #546 (`7a8e10c2`): rastreabilidade completa, migration `20261209070000_team_g3_traceability` (aplicada) e aba G3 no painel admin.
- O dono criou o secret `TEAM_FANOUT_ENABLED=1` no Lovable Cloud. Publicado `7a8e10c2`; o painel mostra "HABILITADA" (lida pelo servidor), 0 demos de equipe e 0 distribuições.
- Gates em `7a8e10c2`: Quality Gates, Queue Semantics, R5.8.3 Preflight, F553 e H.3-E Activation Gate verdes.
- A distribuição real **ainda não foi validada**: depende da primeira demo de equipe com colega verificado do mesmo lado.
