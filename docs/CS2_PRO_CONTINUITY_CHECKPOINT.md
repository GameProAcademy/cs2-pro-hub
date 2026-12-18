# CS2 PRO — Checkpoint central de continuidade

> **Primeira leitura de toda retomada.** Depois deste arquivo, abra **somente** o checkpoint
> da fase ativa. Protocolo: `docs/checkpoints/README.md`. Este arquivo não é verdade
> absoluta: confira o estado real do GitHub (seção 24) e corrija-o se divergir.

Atualizado em: 2026-12-18 04:20 (America/Sao_Paulo) — migração para a stack nova concluída (W7) e W8 aprovada pelo dono

Estados usados: CONFIRMADO · IMPLEMENTADO, NÃO VALIDADO · VALIDADO EM TESTE · VALIDADO EM
PRODUÇÃO · PENDENTE · BLOQUEADO · NÃO APLICÁVEL · HISTÓRICO (registro de uma data passada, não o estado atual).

## ESTADO EXATO PARA RETOMADA

| Item                               | Valor                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Fase atual                         | **Migração CS2 PRO → stack nova** (Supabase `cs2pro` Free, Worker `cs2pro-web` em `gamepro.network`, parser Railway GamePro Ops, R2) — `docs/infrastructure/CS2PRO_MIGRATION.md`                                                                                                                                                                                                                                                                             |
| Etapa atual                        | MISSÃO FINAL (closure): relatório de 20 itens em `docs/infrastructure/CS2PRO_MIGRATION_FINAL_REPORT.md` — 18 PASS, 2 PARTIAL (MFA aguardando novo login do dono; gate de linhagem H.3-E no CI), 0 FAIL; W9 (#707) em produção                                                                                                                                                                                                                                |
| Última etapa concluída             | #705 (W8: identidade em duas colunas, Match Importer, Steam, card FACEIT único; conferência visual aprovada pelo dono em 18/12 04:20 BRT) e #697 (inventário dos segredos do Lovable)                                                                                                                                                                                                                                                                        |
| Operações em andamento             | Nenhuma                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Processos em execução              | Nenhum                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Branch ativa                       | `main`                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Último commit confirmado em `main` | `80d8bf48` (#697) + este PR de checkpoint                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Build validado em produção         | Worker `cs2pro-web` (deploy de #705, 46 bindings); parser Railway `557fe0a4` (build `158c9d6`, semântica `cccdacc`), attestation `cc45296a` VERIFIED; migration R5.8.35 aplicada                                                                                                                                                                                                                                                                             |
| Gates mais recentes                | #703, #704, #705, #697: todos os checks verdes                                                                                                                                                                                                                                                                                                                                                                                                               |
| Problemas abertos                  | Dependem do dono: novo login com MFA (pre-request hook restaurado na migration `20261218081336`) e decisão sobre as 5 partidas sem linhagem verificada que fazem o "H.3-E Activation Gate" falhar em `main`. D01 (GC de_cache `985f5b78…`) segue `blocked_raw_audit` por demo incompleta sem jogadores (limitação conhecida, não regressão). Nomes de time não vêm nas demos. Lovable mantém 3 segredos gerenciados (não usados) e o banco antigo preservado |
| **Próxima ação exata**             | Receber do dono o login com MFA e a decisão do item 12; atualizar o relatório final e só então declarar a migração 100% concluída                                                                                                                                                                                                                                                                                                                            |
| Ações que NÃO devem ser repetidas  | Corte W7, re-pin R5.8.35 (migration `20261218040000`), rotação dos segredos `PARSER_ATTESTATION_*`, remoção dos 26 segredos e despublicação do Lovable, remoção dos domínios no Lovable, merges #697–#705. Não reverter o Lovable como fallback                                                                                                                                                                                                              |
| Ações manuais necessárias          | Testes humanos listados em "Problemas abertos" (somente o dono)                                                                                                                                                                                                                                                                                                                                                                                              |

Migração CS2 PRO, estado em 17/12/2026 (01:00 UTC): W1 aprovada; W2 validada; W3 em teste real com o dono (**não aprovada**): uploads de 107/204 MB chegaram ao R2; processamento destravado por #674 (header da trava nas chamadas H3E91), commit esperado do parser e revisão fixada em staging (`git:cccdacc…`; atualizar Railway + Worker quando o parser mudar); 385,6 MB travava na parte 28 sem erro → #675 (prazos e retry); cards com data de conclusão → #676. W6: #672 comprovado; #677 + agendador `cs2-demo-pipeline-staging` no `cs2pro` (HTTP 200 por minuto); segredo do agendador rotacionado no `cs2pro`. **Gates W7 novos**: recriar as 11 tarefas do `cron.job` do Lovable no `cs2pro`, remover `private.staging_gate_scheduler`, segredos `PARSER_ATTESTATION_*` no Worker de produção. **Próxima ação**: dono repete o upload >350 MB (e pode usar "Tentar novamente" nos cards de 107/204 MB). Detalhes: `docs/infrastructure/CS2PRO_MIGRATION.md` (seções W3 e W6).

Missão de infraestrutura (15/12/2026): retenção de demos v2 (6 h após o processamento) ativa em produção — `docs/infrastructure/DEMO_RETENTION_V2.md` (#649 merge `52f3f9a1`; migration `20261215190000` registrada; Lovable `b746fd4b`; 56 demos de teste apagadas pelo protocolo G.6, dados analíticos intactos; Railway inalterado). Migração para o Supabase `cs2pro`: ensaio completo no destino real (148 tabelas / 130.987 linhas idênticas, Auth, FKs, isolamento entre contas) e evidências RAW no R2 (4.866/4.866) — `docs/infrastructure/CS2PRO_MIGRATION.md` (#651, #652); corte ainda não feito. Em 16/12: W1 aprovada (trava de staging como entrada externa do Worker, teste HTTP real 107/0; incidente de ≈5 min registrado), W2 com staging em `https://cs2pro-web.site-f51.workers.dev` (Workers Builds com autoverificação; pendente do dono: redirects no Auth do `cs2pro` e na FACEIT, `FACEIT_CLIENT_ID`); próximos passos W3–W7 (demos no R2, parser, testes, corte). Antes: homologação sintética Normalizer 1.1.2 → Server Parser 2.0 — `docs/hybrid-parser/NORMALIZER_1_1_2_SYNTHETIC_HOMOLOGATION.md` (PR #648 aberto, aguardando autorização de merge; E2E descartável PASS; produção inalterada; FACEIT/GC/Steam reais NOT TESTED). Antes: Normalizer 1.1.2 em produção — `docs/hybrid-parser/NORMALIZER_1_1_2_RELEASE_READINESS.md` §10 (#646 merge `24fdf409`; Lovable `1dcb1301`; sem migration; Railway inalterado). Pendente do dono: importações reais FACEIT/GC/Steam na conta de teste. Última missão concluída: Normalizer 1.1 hardening — `docs/hybrid-parser/NORMALIZER_1_1_HARDENING_REPORT.md` (#644, `main` `ea1d1caf`, publicação Lovable `75ee3219`; sem migration; Railway inalterado). Antes: HYBRID PARSER INTEGRATION 1.0 (#642, `main` `d02972431a44`, publicação Lovable `9228edf3`) — `docs/checkpoints/HYBRID_PARSER_1_0_CHECKPOINT.md` (shadow permanente: servidor único autor; normalizador universal; sem migration; Railway inalterado). Última missão concluída: UX 1.1 — `docs/ux-mobile/UX_1_1.md` (#621–#626; sem migration; Railway inalterado). Antes: UX/UI Mobile + Animações de Navegação 1.0 — `docs/ux-mobile/FECHAMENTO.md` (#614–#618; sem migration; Railway inalterado). Antes: PX 2.0 fechamento — `docs/px2/FECHAMENTO.md` (#606–#611; sem migration; Railway inalterado). Antes: PX 2.0 — `docs/px2/README.md` (#601–#603; sem migration; Railway inalterado). Antes: SECURITY PROGRAM ADVANCED DEFENSE — `docs/security/CS2_PRO_SECURITY_PROGRAM_ADVANCED_DEFENSE.md` (#592–#599; migrations `20261211130000_security_events`, `20261211140000_security_email_second_factor`, `20261211150000_security_upload_quota`; Turnstile ativo; Railway inalterado). Antes: SECURITY PROGRAM CORE PROTECTION — `docs/security/CS2_PRO_SECURITY_PROGRAM_CORE_PROTECTION.md` (#586–#590; migrations `20261211100000_security_optional_mfa`, `20261211110000_security_session_management`; bundle `index-C4PLDVlP`; Railway inalterado). Antes: PROMPT MESTRE ÚNICO — `docs/mission-prompt-mestre-unico/REPORT.md` (#579–#584; NAV 1.0, PWA 2.0, bandeiras, legal, IA multiprovider, Match Importer 1.3.0; sem migration; Railway inalterado). Antes: Security Hardening 1.0 — `docs/security/CS2_PRO_SECURITY_HARDENING_1_REPORT.md` (#567–#570; migrations `20261210120000_security_account_session_access`, `20261210121000_security_disclosure_and_storage`; deploy `5709be49`, bundle `index-So1U8THf`; Railway inalterado). Antes: UX Times + Perfil + Sender + Match Importer 2.0 + Legal — `docs/mission-ux-importer/REPORT.md` (#562–#565; migration `20261210100000_terms_acceptance`). Antes: MISSÃO 3 — `docs/mission3/README.md` (F1–F14; PRs #548–#557; migrations `20261209080000` team_assistant, `20261209090000` team_change_outbox, `20261209100000` admin_alerts, `20261209110000` account_lifecycle, `20261209120000` marketing_consent; Railway inalterado). Antes: MISSÃO 2 final hardening — `docs/mission2/README.md` e `docs/mission2/PRODUCTION_VALIDATION.md` (PRs #517–#520, migrations `20261207150000`/`20261207170000`, deploy `cb886f30`, bundle `index-Cv7z9xw2`; Railway inalterado). Antes: ONBOARDING & GUIDED ACADEMY 1.0 — `docs/onboarding/*`, `docs/guided-academy/*` (PRs #514/#515, sem migration, Railway inalterado). Antes: VGL 7.0.1 — `docs/vgl7/VGL7_1_MAPS_AI_COACH_REFINEMENT.md` (#510–#513). Antes: VGL 7.0 — `docs/vgl7/VGL7_CHECKPOINT.md` e `docs/vgl7/VGL7_FINAL_VALIDATION.md` (PRs #507/#508, main `0570cdb1`, migration `20261203140000_vgl7_tactical_annotations`, deploys `9b226b11`/`9c5b27aa`, bundle `index-D65zHSit`; Railway inalterado). Antes: Coach Personality 2.0 — `docs/coach-identity/COACH_PERSONALITY_2_REPORT.md` (PRs #475–#483; main final após #482 = `6ef7727a`, deploy `f5a969c6`, bundle cliente `index-CF3Y269G`; retentativa única em truncagem com identidade; Jab Jabich substitui sycrone — id `jab_jabich`; migration `20261201100000_coach_identity_jab_jabich` registrada; 8 ilustrações em `public/coach-identity/`; popup de identidade; exemplos de temperamento nativos nos 5 idiomas; `COACH_MAX_REPLY_TOKENS` 6144; Railway inalterado; pendências: logout/login pelo dono, miolo das seções ainda parecido entre temperamentos, Jab Jabich nem sempre curto, taxa de truncagem a monitorar). Antes: Coach Identity / Meu Treinador — `docs/coach-identity/README.md`, `RESEARCH.md` e `PRODUCTION_REPORT.md` (PRs #471 ajustes, #472 feature, #473 correções; main `a875ebaa`; migration `20261130100000_coach_identity` registrada; deploys `ef94fa47`, `5ad175ef`, `df23e820`; Railway inalterado; pendência: aderência ao temperamento fraca no gpt-oss-20b). Antes: VGL 6.0 acabamento — `docs/vgl6/VGL6_FINISHING.md` e `docs/vgl6/VGL6_FINISHING_PRODUCTION.md` (PRs #467/#468/#469, main `3a952311`, deploy `b68b76b6`, bundle `index-DdHe5uf4`; pistola principal = mais abates; Arsenal no AI Coach; React #418 corrigido; card CT vs TR no Raio-X). Antes: CS2.MATCH-RESULT.V1 — `docs/match-result/MATCH_RESULT_CHECKPOINT.md` e `docs/match-result/MATCH_RESULT_PRODUCTION_REPORT.md` (PRs #464/#465, main `1c5f7867`, migration `20261129160000`, deploy `99c7f135`, bundle `index-C01VOTyb`). Antes: VGL 6.0 (Arsenal) — `docs/vgl6/VGL6_CHECKPOINT.md` e `docs/vgl6/VGL6_REPORT.md` (PR #462, main `0a754773`, migration `20261129140000`, deploy `320b8875`, bundle `index-D7OECHYm`). Antes: VGL 5.4 (#461). Antes: VGL 5.3 — `docs/vgl53/VGL53_CHECKPOINT.md`. Antes: VGL 5.2 — `docs/vgl52/VGL52_CHECKPOINT.md` e `docs/vgl52/VGL52_FINAL_REPORT.md`. Antes: VGL 5.1 — `docs/vgl51/VGL51_CHECKPOINT.md` e `docs/vgl51/VGL51_FINAL_REPORT.md`. Antes: VGL 5.0 — `docs/checkpoints/VGL5_CHECKPOINT.md` e `docs/vgl5/VGL5_REPORT.md`. Antes: UX-1.0 — `docs/checkpoints/UX1_0_CHECKPOINT.md`. Missão anterior: Steam/Valve — `docs/steam/STEAM_CHECKPOINT.md`. Última fase concluída: PM5 — `docs/pm5/PM5_CHECKPOINT.md` e `docs/pm5/PM5_REPORT.md`.

## 1. Identificação

Projeto: CS2 PRO Hub / CS2 PRO AI Coach · Repositório: `GameProAcademy/cs2-pro-hub` ·
Aplicação: https://gamepro.network · Banco e publicação: Lovable Cloud (projeto `91478977-…`; a conta Supabase pessoal
vazia **não** é o banco de produção) · Parser: Railway (`cs2-demo-parser`).

## 2. Estado atual do projeto

- `main` = `10da2e7f` (2026-11-18, fechamento do PM5). HISTÓRICO: `f1cb9e8e` fechou o PM4; `ad7b73b2` era o último funcional do PM3; `10e90693` (#318) foi o fechamento documental.
- Fundação publicada: Score `pro-score-v1` e DNA `dna-weighted-v2`.
- **PM1** (4.2.1–4.2.2): concluído e validado em produção (`docs/pm1/PM1_EXECUTION_REPORT.md`).
- **PM6** (compatibilidade de demos, integridade de partida, nicks, segurança): **concluído** em 2026-11-14 (#290 `66d4af1d`; `docs/pm6/PM6_FINAL_REPORT.md` §11, "pronto para o PM2, com ressalvas classificadas").
- **PM2** (4.2.3–4.2.4, módulos B e I): **COMPLETE** em 2026-11-17 (`docs/pm2/PM2_FINAL_REPORT.md` §30).
- Parser em produção: R5.8.32 (`4f7466ec`, demoparser2 0.42.2; Railway `c372485e`), com evidência de vencedor por round (R-07). HISTÓRICO: R5.8.31 `0c646583` / `584ea563`; R5.8.30 `768646ea` / `3335c88d`.
- **PM3** (4.2.5–4.2.6, módulos C e D): **concluído** em 2026-11-17 (`docs/pm3/PM3_REPORT.md` C6, #318 `10e90693`).
- **PM4** (4.2.7–4.2.8, módulos E, F, G e histórico/DNA de J): **concluído** em 2026-11-17 (`docs/pm4/PM4_REPORT.md` C6).
- **PM5** (4.2.9–4.2.10, módulos H, I e J; FACEIT; Coach; revisão mensal): **encerrado** em 2026-11-18 (`docs/pm5/PM5_REPORT.md` C6, #342 `10da2e7f`). FACEIT: conectar/desconectar/reconectar validados pelo usuário; importação de partidas reais e login novo por FACEIT não validados; benchmark profissional indisponível; revisão mensal só como prévia, sem envio.

## 3. Objetivo da missão vigente

**Missão vigente: nenhuma. Última: integração Steam/Valve (encerrada em 2026-11-18)** — checkpoint `docs/steam/STEAM_CHECKPOINT.md`, documentação `docs/steam/STEAM_INTEGRATION.md`. PM5 encerrado (#342). HISTÓRICO — PM4: Fases 4.2.7 (economia e impacto por round; módulos E e F) e 4.2.8 (evolução e consistência;
módulo G, com a parte histórico/DNA do módulo J), até produção, nos 5 idiomas, com métricas só quando a telemetria as
sustenta. Prompt: Prompt Mestre 4 atualizado em 2026-11-17 (o adendo prevalece). Comparativos Pro/coortes ficam no PM5. Limites:

- nenhum prompt ao agente Lovable;
- nenhum reprocessamento em massa;
- nada de Tutor LMS;
- Coach continua em OpenRouter `openai/gpt-oss-20b`, sem fallback.

Missões concluídas: fundação; protocolo de continuidade (#260, #261); metodologia (2026-11-11); mapeamento 4.2 (#263);
PM1 (#264–#277); PM6 (#278–#290); PM2 (#291–#308); PM3 (#309–#318); PM4 (#319–#325); PM5 (#326–#342).

## 4–5. Fase 4.2: entregas, módulos, Prompts Mestres e fases do protocolo

- Especificação original: `docs/specifications/CS2_PRO_Fase_4_2_Especificacao_Tecnica_Funcional_Mestre.md`
  (byte a byte, SHA-256 `989ec11f…`). Mapeamento: `docs/specifications/FASE_4_2_MAPEAMENTO.md`.
- **10 entregas** `4.2.1`–`4.2.10` e **módulos** `A`–`J`: confirmados no original (§8, §9, §34).
- **Prompts Mestres: divisão confirmada pelo dono em 2026-11-12** (`docs/specifications/README.md`):
  - PM1 = 4.2.1–4.2.2 (A, B);
  - PM2 = 4.2.3–4.2.4 (B, I);
  - PM3 = 4.2.5–4.2.6 (C, D);
  - PM4 = 4.2.7–4.2.8 (E, F, G, J);
  - PM5 = 4.2.9–4.2.10 (H, I, J).
- **PM6** (2026-11-13) é uma missão transversal de compatibilidade de demos, executada antes do PM2.
- As "Fases 1–5" originais deste protocolo correspondem aos PM1–PM5.
- Os arquivos `checkpoints/PHASE_*` ficam como histórico. O estado por PM vive em
  `docs/pm1/`, `docs/pm6/`, `docs/pm2/`, `docs/pm3/`, `docs/pm4/` e `docs/pm5/`.

| Fase    | Nome / escopo                    | Situação                                | Checkpoint                    |
| ------- | -------------------------------- | --------------------------------------- | ----------------------------- |
| 1 (PM1) | 4.2.1–4.2.2, módulos A e B       | CONCLUÍDA, validada em produção         | `pm1/PM1_EXECUTION_REPORT.md` |
| PM6     | Compatibilidade de demos         | CONCLUÍDA (2026-11-14, #290)            | `pm6/PM6_FINAL_REPORT.md`     |
| 2 (PM2) | 4.2.3–4.2.4, módulos B e I       | COMPLETE (2026-11-17; relatório §30)    | `pm2/PM2_FINAL_REPORT.md`     |
| 3 (PM3) | 4.2.5–4.2.6, módulos C e D       | CONCLUÍDA (2026-11-17, #318)            | `pm3/PM3_CHECKPOINT.md`       |
| 4 (PM4) | 4.2.7–4.2.8, módulos E, F, G e J | CONCLUÍDA (2026-11-17)                  | `pm4/PM4_CHECKPOINT.md`       |
| 5 (PM5) | 4.2.9–4.2.10, módulos H, I e J   | ENCERRADA (2026-11-18, #342 `10da2e7f`) | `pm5/PM5_CHECKPOINT.md`       |

## 6–8. Fase em execução, última etapa, próxima ação

Ver "ESTADO EXATO PARA RETOMADA".

## 9. Arquivos analisados (fundação)

Lista e evidências em `checkpoints/FOUNDATION_CHECKPOINT.md` §C e em
`docs/foundation/FOUNDATION_REPORT.md`.

## 10. Arquivos modificados (fundação)

`src/lib/playerDna.ts`, `playerDnaSnapshot(.server).ts`, `quarantineRead.server.ts`,
`playerData.functions.ts`, `proScore.ts`, `proScore.functions.ts`,
`components/real/{RealDna,RealProScore}.tsx`, rotas `dashboard.tsx` e `performance.tsx`,
`coach/coachContext.ts`, `coach.functions.ts`, i18n (5 idiomas), testes e
`docs/reference/{PRO_SCORE,COACH_CONTEXT,METRICS_CATALOG}.md`.

## 11. Decisões técnicas (resumo; justificativas no relatório de fundação)

1. Score é índice absoluto, sem percentil/tier/benchmark; pesos são decisão de projeto v1.
2. Score não é persistido; `player_score_snapshots` permanece vazia e sem uso.
3. DNA v2: média ponderada pela amostra; complementos e amostras finas fora do índice.
4. Leituras (GET) não escrevem; snapshot do DNA por POST próprio.
5. Quarentena H.3-E respeitada na leitura do jogador, falhando fechado.
6. Nenhum item novo de menu; módulos A–F irão em abas de uma futura `/matches/$matchId`.
7. Guard de resposta do Coach não foi alterado; os fatos passaram a levar o Score numérico.
8. **Decisões de produto de 2026-11-11** (detalhe e rótulos em `docs/product/CS2_PRO_PRODUCT_METHODOLOGY.md`):
   DNA = indicadores internos 0–100 sem alegação de calibração (§3, §7); `pro-score-v1` e pesos
   preservados, heurísticos, nova metodologia = nova versão (§8–§10); inteligência espacial
   aprovada como objetivo, arquitetura proposta mas **não implementada** (§11–§13); vocabulário
   único de estados de dados mapeado sobre os existentes (§14); regras de versionamento (§18).

## 12–13. Problemas encontrados e correções

| Problema                                                                                    | Correção | Estado               |
| ------------------------------------------------------------------------------------------- | -------- | -------------------- |
| Score inexistente                                                                           | PR #257  | VALIDADO EM PRODUÇÃO |
| DNA v1: dupla contagem, média de razões, amostra fina, GET com escrita, quarentena ignorada | PR #256  | VALIDADO EM PRODUÇÃO |
| Coach perdia o Score real (guard só aceita números numéricos nos fatos)                     | PR #258  | VALIDADO EM PRODUÇÃO |

## 14. Testes executados

- PM2 (2026-11-17):
  - vitest 685/685 nas suítes de UI/lib tocadas;
  - `pytest scripts/tests scripts/ci` 461;
  - E2E de browser em produção 12/12 (run 44062163308): contas A e B, isolamento A→B e B→A, regressão dos formulários de autenticação.
  - Detalhe: relatório PM2 §28–§30.
- HISTÓRICO, PM1/R5.8.25: worker 554, scripts 423, vitest com cerca de 2.360 aprovados; CI verde no SHA exato de cada PR e em `e2d2bdd6`.
- HISTÓRICO, fundação: 2311 aprovados, 1 ignorado, 0 falhas.

## 15. Testes pendentes

Do PM3, a definir no plano C2 (`docs/pm3/`). Herdados: tabela do Score em celular com dados reais; idiomas ≠ pt-BR verificados em
produção (o E2E roda em pt-BR).

## 16–17. Branches, commits e PRs

| PR                                                                             | Branch                                                           | Merge em `main`       | Estado                                                          |
| ------------------------------------------------------------------------------ | ---------------------------------------------------------------- | --------------------- | --------------------------------------------------------------- |
| #256 DNA v2                                                                    | `fix/player-dna-v2`                                              | `0ebfedf2`            | merged                                                          |
| #257 Score v1                                                                  | `feat/pro-score-v1`                                              | `975c7d11`            | merged                                                          |
| #258 Coach/Score                                                               | `fix/coach-score-facts`                                          | `f1276859`            | merged                                                          |
| #259 Relatório de fundação                                                     | `docs/foundation-report`                                         | `13cfcde8`            | merged                                                          |
| #260 Protocolo de continuidade                                                 | `docs/continuity-checkpoints`                                    | `72fb0cdb`            | merged                                                          |
| #261 Checkpoint pós-#260                                                       | `docs/continuity-after-260`                                      | `106f20c6`            | merged                                                          |
| #262 Metodologia                                                               | `docs/product-methodology`                                       | `b2c8219c`            | merged (PR `82efb867`, 5 checks verdes)                         |
| #263 Marco 0 Mapeamento 4.2                                                    | `docs/fase-4-2-mapping`                                          | `bf57069e`            | merged, gates verdes                                            |
| #264 Marco 1 round-context-v1                                                  | `feat/round-context-v1`                                          | `e60a70f6`            | merged, gates verdes, publicado e validado                      |
| #265 Textos do Raio-X                                                          | `fix/xray-side-copy`                                             | `f4460123`            | merged                                                          |
| #266 4.2.1 metric-contract-v1                                                  | `feat/metric-contract-v1`                                        | `4c6f5067`            | merged, gates verdes                                            |
| #267 spatial-v1 camada A (parser)                                              | `feat/spatial-v1-event-positions`                                | `4badf606`            | merged; release R5.8.24 concluída (#268/#269)                   |
| #270–#273 PM1 A–D                                                              | `feat/pm1-*`                                                     | `e6e507d3`…`ea7ed8df` | merged, publicados (`/maps`)                                    |
| #274 Polimento do heatmap                                                      | `fix/pm1-heatmap-ui-polish`                                      | `616c51f8`            | merged                                                          |
| #275 demoparser2 0.42.2 (R5.8.25)                                              | `release/r5-8-25-demoparser2-0422`                               | `c3593d48`            | merged; worker no ar (`d57b9089`)                               |
| #276 Re-pin R5.8.25                                                            | `release/r5-8-25-repin`                                          | `67655b5a`            | merged; migration aplicada; atestação VERIFIED                  |
| #277 Evidência PM1 / matriz                                                    | `docs/pm1-r5825-evidence`                                        | `e2d2bdd6`            | merged; CI verde em `e2d2bdd6`                                  |
| #278 PM6 PR A Reconciliação/corpus                                             | `docs/pm6-a-reconciliation`                                      | `0bdb2719`            | merged, 5/5 verde                                               |
| #279 PM6 PR F Revisão FACEIT/GC                                                | `fix/pm6-f-faceit-gc-event-review`                               | `7e84f6da`            | merged; worker no ar (`2f0e6812`, R5.8.26)                      |
| #280 PM6 PR B Harness                                                          | `feat/pm6-b-compat-harness`                                      | `3b7680b9`            | merged, 5/5 verde                                               |
| #281 PM6 checkpoint                                                            | `docs/pm6-checkpoint-after-278-280`                              | `ba6e6016`            | merged                                                          |
| #282 Re-pin R5.8.26                                                            | `release/r5-8-26-repin`                                          | `90689c95`            | merged, 7/7; migration aplicada; atestação VERIFIED; H.3-E PASS |
| #283–#290 PM6 (docs, segurança, integridade, nicks, R5.8.27, relatório final)  | `docs/pm6-*`, `fix/pm6-*`, `feat/pm6-*`, `release/r5-8-27-repin` | `8f6e915f`…`66d4af1d` | merged (#290 fecha o PM6)                                       |
| #291–#297 PM2 (C0–C2, death context/review, replay, Coach, R5.8.28, relatório) | `docs/pm2-*`, `feat/pm2-*`, `release/r5-8-28-repin`              | `ed124279`…`883f68e2` | merged                                                          |
| #298 `/maps` com parâmetros extras                                             | `fix/maps-unknown-search-params`                                 | `3eee0480`            | merged                                                          |
| #299 Radar de 5 mapas validado                                                 | `feat/validate-radar-five-maps`                                  | `e04893ab`            | merged                                                          |
| #300 Morte de BOT substituído (FACEIT)                                         | `fix/faceit-bot-replacement-world-deaths`                        | `47ba6ffe`            | merged; worker R5.8.29 (`3375b68b`)                             |
| #301 Re-pin R5.8.29                                                            | `release/r5-8-29-repin`                                          | `76fa4887`            | merged; migration aplicada; atestação success; H.3-E PASS       |
| #302 Docs PM2 (replay em produção)                                             | `docs/pm2-replay-production-validation`                          | `e20a7459`            | merged                                                          |
| #303 E2E de browser + hook de estado do replay                                 | `test/replay-state-hook`                                         | `6d3b91d7`            | merged                                                          |
| #304 Workflow do E2E                                                           | `fix/pm2-e2e-workflow`                                           | `226e37ce`            | merged                                                          |
| #305 Reautenticação da troca de senha (outra sessão)                           | `fix/password-reauthentication-resend`                           | `c82bbf8a`            | merged                                                          |
| #306 Credenciais nunca na URL (formulários de autenticação)                    | `fix/auth-forms-no-credentials-in-url`                           | `d68a82db`            | merged; publicado (`0719c851`); validado em produção            |
| #307 E2E: hidratação + guard de credenciais                                    | `fix/pm2-e2e-login-hydration`                                    | `b0452747`            | merged; E2E 12/12                                               |
| #308 Fechamento do PM2                                                         | `docs/pm2-closure-e2e-idor`                                      | `ab2d83c6`            | merged                                                          |
| #309 Reconciliação do checkpoint (PM3-0)                                       | `docs/pm3-checkpoint-reconcile`                                  | `6031b334`            | merged                                                          |
| #310 Telemetria PM3 (R5.8.30)                                                  | `feat/pm3-telemetry-r5-8-30`                                     | `768646ea`            | merged; worker R5.8.30 (`3335c88d`)                             |
| #311 Módulo C `/duels` (`cs2.duels.v1`)                                        | `feat/pm3-module-c-duels`                                        | `7f1d8852`            | merged; não publicado                                           |
| #312 Re-pin R5.8.30                                                            | `release/r5-8-30-repin`                                          | `4cacaf5c`            | merged; migration aplicada; atestação pendente (secrets)        |
| #313 Módulo D `/utility` (`cs2.utility.v1`)                                    | `feat/pm3-module-d-utility`                                      | `afa58592`            | merged; não publicado                                           |
| #314 `Server-Timing` do replay                                                 | `perf/replay-server-timing`                                      | `5ad16f13`            | merged; não publicado                                           |
| #315 Coach C/D + E2E `/duels` `/utility`                                       | `feat/pm3-coach-combat-utility`                                  | —                     | aberto, CI                                                      |

PRs abertos antigos (#7–#161, fora desta missão): não tocados; alguns são autorizações H.3-E
do dono. Não fazer merge nem fechar sem instrução.

## 18. Estado do CI

Atual: ver "Gates mais recentes" na tabela de retomada. Padrão conhecido: a H.3-E dispara cedo em todo merge e falha com
`RUN_NOT_COMPLETED` enquanto os Quality Gates rodam; a execução seguinte, depois do F553, passa (§21 item 5).

HISTÓRICO:

- `e2d2bdd6` (2026-11-13): gates verdes; H.3-E PASS 18/18 (43377084815).
- R5.8.26: #282 7/7; atestação 43523117499; H.3-E PASS (43523214027).

## 19. Publicação e deploy

- App atual: publicação `0719c851` de `d68a82db` (2026-11-17). Validado em produção (relatório PM2 §29): `/login` com
  `method="post"` e `fieldset disabled` antes da hidratação.
- Worker atual: Railway `3375b68b` (`47ba6ffe`, R5.8.29). Source persistente alinhado; o `4716f894` do §21 item 10 está resolvido.
- Publicação do app pelo conector (`deploy_project`):
  - **HISTÓRICO:** a regra do PM6 §14 (2026-11-13) deixava a publicação como ação manual do dono.
  - No PM2, o dono autorizou publicar pelo conector.
  - O Prompt Mestre 3 atualizado autoriza publicar e fazer deploy após os gates.
  - Publicação nunca é feita pelo agente Lovable.

HISTÓRICO: app `67655b5a` e `e2d2bdd6` (2026-11-13); worker `d57b9089` (`c3593d48`).

## 20. Gates de segurança e critérios não comprovados

Inalterados e preservados: RLS, ownership, autenticação, autorização no servidor, admin
master, rate limits, idempotência, leases, reservations, response guards, parser identity,
build pin, H.3-E, runtime attestation, gates de ativação. Coach: OpenRouter
`openai/gpt-oss-20b`, sem fallback. Não comprovado: logs do servidor de produção.

## 21. Riscos e limitações conhecidas

1. Índices por dimensão do DNA não calibrados (regra "< 60" do Raio-X e prioridade de treino).
2. Pesos do Score não ajustados estatisticamente.
3. Posições: o parser no ar (R5.8.29) emite posição do atacante e da vítima no tick da morte e trajetórias por round
   (`cs2.round-trajectory.v1`, a cada 16 ticks, desde R5.8.28). Partidas antigas continuam sem essas posições (nada reprocessado).
4. `buy_context` e `survived` vazios em `round_players`; `weapon_fire` sem autor.
5. H.3-E Activation Gate falha na 1ª execução de todo merge e passa na 2ª.
6. `gate1d.test.ts` estourou 5 s uma vez no CI (hipótese: carga do runner).
7. Amostra de produção mínima (3 perfis, 6 partidas, 5 linhas de features).
8. Constantes de normalização do DNA (ex.: ÷120, ÷12, ÷0,4, ÷2,5, rating ÷1,6) funcionam como
   escalas de referência sem fonte (metodologia §3.2).
9. Posições contínuas: desde R5.8.28 há trajetórias por round, só xyz e vivo/morto, sem ângulos de visão nem velocidade.
   Exposição e isolamento continuam NOT_SUPPORTED (relatório PM2 §16).
10. HISTÓRICO (resolvido no R5.8.28/R5.8.29): o Source persistente da Railway apontava `4716f894`. Hoje aponta o commit
    da release ativa (`47ba6ffe`). Releases usam troca de Source + um único build (relatório PM2 §1).
11. O `/version` do worker declara `parser.version` por constante; a versão instalada só aparece no preflight
    autenticado e não é comparada no startup (reconciliação PM6 §B.3).
12. `L04-MATCH-RESULT-UNRESOLVED` bloqueia identidade de time, placar e resultado da partida. O
    lado vencedor do round **existe** e foi validado (mapeamento §4) — correção de 2026-11-12.
13. `L02` (domínio de ticks) e `L03` (usercmd) restringem densidade/replay/movimento e
    mira/counter-strafe da 4.2 (mapeamento §4).
14. Não existe mecanismo de feature flag, embora a especificação mande reutilizá-lo.
15. Dependências transitivas do parser não fixadas (pandas, numpy, polars, pyarrow): os builds de 2026-11-12/13 resolveram pandas 3.1.1 / numpy 2.5.4; saída conferida idêntica na demo de benchmark. Fixá-las é uma mudança de runtime a decidir.
16. demoparser2 0.42.0 não lê demos atuais do CS2 (`EntityNotFound`); por isso a R5.8.25 (0.42.2). O parser de navegador A9.1 continua WASM 0.42.0 (fora de produção).
17. `_EVENT_OTHER_PROPS` do parser nunca chegou às linhas de produção (pendente de validação).
18. Alerta de segurança do Lovable no publish de 2026-11-13 (dono publicou com "Atualizar mesmo assim"). Triagem
    read-only (`pg_policies`, 2026-11-13 ~23:00Z), sem alteração:
    - Crítico "storage não liga arquivos ao dono" (3 políticas). Hipótese mais provável: as 3 políticas
      `r5_forensic_staging_objects_master_{insert,select,update}`. São restritas a `is_admin_master` e a **um** objeto
      de nome fixo no bucket privado `r5-forensic-staging`, e vêm de 2026-09-22/23 (`0cbcd5c4`, `e52450fd`). `demos_*` e
      `avatars_*` exigem pasta = `auth.uid()` (exceção de staff/admin só em SELECT). Todos os buckets são privados.
      Não há evidência de qual política o scanner apontou.
    - Aviso "5 tabelas com acesso liberado": `lessons`, `lesson_skills`, `lesson_translations`, `skills`, `skill_translations`
      têm SELECT `true` para `public` (catálogo de aulas). As demais políticas `true` são de `service_role`.
    - Nenhuma política de storage ou dessas tabelas foi tocada pela R5.8.26 (só a migration `20261113213000`, em duas funções).
    - Mudar isso altera RLS/autorização: exige decisão do dono. Não usar "Tentar corrigir" do Lovable (PM6 proíbe operar o agente).

## 22. Dependências de ações manuais (dono do projeto)

1. ~~Enviar os cinco Prompts Mestres; confirmar o módulo J~~: resolvido em 2026-11-12.
2. HISTÓRICO: conectores Railway, Lovable e remote-devices restabelecidos (usados no PM2 em 2026-11-14/17).
3. Autorização específica continua exigida para: reprocessar/backfill de demos reais, mudanças
   destrutivas, segurança, billing e custos relevantes.

4. **PM2 (feito em 2026-11-17):** duas contas reais de teste, A e B, e os 4 secrets `PM2_E2E_*`. Troca da senha da conta A
   (exposta na URL na run 44035115612, antes do #306): **confirmada pelo dono** em 2026-11-17. Nenhum segredo registrado.

5. **PM3 / R5.8.30 (feito em 2026-11-17):** nos secrets do app (Lovable → Cloud → Secrets):
   `DEMO_PARSER_EXPECTED_REVISION` = `DEMO_PARSER_EXPECTED_BUILD_REVISION` = `git:768646ea76646219b1749f9fd2e757703292a24c`;
   `H3E91_EXPECTED_WORKER_BUILD_COMMIT` = `768646ea76646219b1749f9fd2e757703292a24c`. Depois: uma demo nova de FACEIT ou GC
   (HLTV não traz `player_blind`) enviada pela conta A, para validar C/D em produção.

## 22-A. Estado do PM2 no fechamento (2026-11-17, HISTÓRICO)

| Item                | Estado                                                                                                                              | Evidência                     |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- |
| PRs                 | #291–#308 merged (fechamento: #302 `e20a7459`, #303 `6d3b91d7`, #304 `226e37ce`, #306 `d68a82db`, #307 `b0452747`, #308 `ab2d83c6`) | GitHub                        |
| Railway / release   | R5.8.29: deployment `3375b68b` SUCCESS (`4ef83d14` SKIPPED pelo freeze; `bb92ed95` REMOVED)                                         | `list-deployments` 2026-11-17 |
| Runtime identity    | `git:47ba6ffe…` nos 2 hosts, demoparser2 0.42.2, `declared_revision_matches` true                                                   | `/version` 2026-11-17         |
| Atestação / H.3-E   | run 44013092142 success; H.3-E PASS 18/18 em `76fa4887`                                                                             | Actions                       |
| Demo FACEIT Nuke    | job `93450453` processado, 181 kills, 0 kills sem vítima                                                                            | relatório §24, §26            |
| Replay em produção  | VALIDADO: 24/24 rounds, 7274 amostras, play/pause, deep link de `/deaths`                                                           | relatório §5, §26             |
| Mapas               | VALIDATED: Dust2, Mirage, Inferno, Nuke, Ancient, Anubis e Cache. NOT_VALIDATED: Overpass, Train e Vertigo                          | relatório §22                 |
| Pendências formais  | nenhuma. IDOR em dois sentidos e E2E de browser 12/12 em produção (run 44062163308)                                                 | relatório §28, §30            |
| Riscos residuais    | latência do segmento de 2,7–3,0 s (hipótese em §27); alerta de segurança do Lovable NOT_VERIFIED; etapa E DEFERRED                  | relatório §16, §21, §25, §27  |
| Decisão / sequência | PM2 COMPLETE; PM3 autorizado em 2026-11-17 e ativo; a latência entra no PM3 como item de observabilidade                            | relatório §20, §30            |

## 23. Checkpoints individuais

`docs/checkpoints/VGL5_CHECKPOINT.md` (última missão: VGL 5.0) · `docs/checkpoints/UX1_0_CHECKPOINT.md` · `docs/pm3/PM3_CHECKPOINT.md` · `docs/checkpoints/FOUNDATION_CHECKPOINT.md` (fundação, concluída) ·
`docs/checkpoints/PHASE_{1..5}_CHECKPOINT.md` · protocolo em `docs/checkpoints/README.md`.
Preexistente e preservado: `docs/A9_1_CONTINUITY_CHECKPOINT.md`.
Documentos de referência: `docs/product/CS2_PRO_PRODUCT_METHODOLOGY.md`,
`docs/product/CS2_PRO_PRODUCT_RESEARCH_AND_BENCHMARKS.md`, `docs/specifications/README.md`,
`docs/foundation/FOUNDATION_REPORT.md` (histórico, não reescrever).

## 24. Como continuar

1. Ler este arquivo; depois só o checkpoint da fase ativa.
2. Conferir: `git fetch && git log --oneline -5 origin/main`; PRs abertos da missão; checks
   do último commit de `main`; `latest_commit_sha` do projeto no Lovable.
3. Se algo divergir daqui, corrigir este arquivo **antes** de continuar.
4. Retomar na "Próxima ação exata". Não repetir o que a tabela de retomada proíbe.

## RESUMO PARA PRÓXIMA SESSÃO

> **Estado em 2026-12-17 11:20 UTC** (W3 aprovada; W6 e W7 **em andamento**; corte **bloqueado**):
>
> - `main` `460270d`, com #679–#688 mergeados. Worker de staging com o deploy de `a2da027`. Quality Gates e atestação R11.2 com `success`.
> - **Comprovado depois do deploy:**
>   - eventos `cron.auth_failed`;
>   - monitor do parser (`available`);
>   - fingerprints do staging (0 duplicatas);
>   - 7 tarefas agendadas no staging com 0 falhas;
>   - Sender bloqueado no staging;
>   - regressão da trava do staging com 108 aprovadas e 0 falhas.
> - **Não executado, de propósito:** `account-lifecycle` no staging (avançaria o ciclo de cópias de contas reais); fica para um ensaio em banco descartável.
> - **Próximos passos técnicos:**
>   - ensaio do `account-lifecycle`;
>   - proteção do RAW (depois de D5);
>   - Worker, buckets e parser de produção (depois de D9);
>   - zona DNS na Cloudflare (depois de D10);
>   - ensaio de rollback.
> - **Dependências do dono D1–D10:** `docs/infrastructure/CS2PRO_READINESS.md`.

> Atualização 2026-12-17 11:00 UTC (migração CS2 PRO, W3→W7 — corte BLOQUEADO):
>
> - **W3 APROVADA às 10:46 UTC.** As 3 demos reais foram excluídas após 6 h (`retention_expired`, verificadas, 1ª tentativa). A RAW do staging está idêntica à linha de base (digests banco = R2), e partidas e métricas foram preservadas (`docs/infrastructure/CS2PRO_MIGRATION.md`).
> - **Mergeados em 17/12, depois da verificação:**
>   - #681 (REVOKE em funções de gatilho);
>   - #684 (monitor do parser; migração aplicada no `cs2pro` antes do merge);
>   - #683 (eventos de recusa do agendador);
>   - #687 (trava de saída no staging);
>   - #688 (mídia de times no R2);
>   - #686 (fingerprints de credenciais);
>   - #680 (11 tarefas agendadas e testes isolados: 6/6 PASS, com rollback);
>   - #682 (auditoria W6/W7);
>   - #685 (corte, rollback, FACEIT, RAW, prontidão).
> - **Backup:** `cs2pro` no `db-backup` diário, com restauração real provada. O R2 ainda sem proteção (proposta em `CS2PRO_RAW_PROTECTION.md`).
> - **Dependências do dono:** `docs/infrastructure/CS2PRO_READINESS.md`.

> Atualização 2026-12-14 (Server Parser 2.0, EM PRODUÇÃO):
>
> - Motor B (#636, `d8d76880`) servindo no Railway `5808f41e`; re-pins R5.8.33 (#637) e R5.8.34 (#639) aplicados; attestation `496f75a2` VERIFIED.
> - Homologação final em 8 vCPU: 46/46 execuções idênticas; job −33,5% a −49,6%; 1 job por réplica (2×D27 estoura 8 GB).
> - Ensaio de rollback feito: o redeploy mantém as variáveis, então um rollback real repõe também `PARSER_REVISION`/`PARSER_BUILD_REVISION`. Ver `docs/H3E_RELEASE_IDENTITY_TRACEABILITY.md`.
> - Pendências: excluir `parser-homolog` e o volume; D01 bloqueada na auditoria RAW (anterior à release); validar a extensão quando houver demo.

> Atualização 2026-12-02 (VGL Admin 1.0):
>
> - Administração reconstruída como "Command Center" (sidebar agrupada, command palette, Command Center com dados reais, gestão de usuários com filtros/ordenação no servidor e perfil em página). Ver `docs/ux1/VGL_ADMIN_1_0.md`.
>
> Atualização 2026-12-02 (Meu Raio-X, card CT vs TR):
>
> - Operadores táticos (CT à esquerda virado para a esquerda, TR à direita virado para a direita) no lugar das silhuetas; mesmos dados e fontes. Ver `docs/ux1/XRAY_CT_TR_OPERATORS.md`.
>
> Atualização 2026-11-28 (VGL 5.1):
>
> - `main` `ac0ed668` + o PR documental. 12 frentes publicadas (deploy `730d8151`, bundle `index-CeYbIuH3`) e validadas em produção (#445–#454).
>   Ver `docs/vgl51/VGL51_CHECKPOINT.md`. Pendências: FACEIT com partida real, PWA em aparelhos reais, perfil com foto.
>
> Atualização 2026-11-28 (VGL 5.0):
>
> - `main` `ab1cb961` + o PR documental. 10 frentes publicadas (deploy `a28754af`) e validadas em produção (#436–#443). Ver
>   `docs/checkpoints/VGL5_CHECKPOINT.md`. Pendente: validar o perfil público ligado (switch do dono).
>
> Atualização 2026-11-27 (VGL 4.0):
>
> - `main` `c9ca9c99` + o PR de fechamento. Publicado e validado em produção (#426–#429). Ver
>   `docs/checkpoints/UX1_0_CHECKPOINT.md` §2.22 e `docs/ux1/VGL4_FINAL_VALIDATION.md`.
>
> Atualização 2026-11-27 (VGL 3.0):
>
> - `main` `aa3129cc` + o PR de fechamento. Publicado e validado em produção (#421–#424). Ver
>   `docs/checkpoints/UX1_0_CHECKPOINT.md` §2.21 e `docs/ux1/VGL3_FINAL_VALIDATION.md`.
>
> Atualização 2026-11-27:
>
> - `main` `41417bde` + o PR de fechamento da continuação da VGL 2.0 (#415–#419), publicado (deploy `2c9ead87`)
>   e validado em produção. Detalhes em `docs/checkpoints/UX1_0_CHECKPOINT.md` §2.20 e
>   `docs/ux1/VGL2_CONTINUATION.md`. Pendente: inspeção visual do admin com sessão de administrador.

> Atualização 2026-11-26:
>
> - `main` `229fe5a8` + o PR de fechamento do /upload.
> - /upload "Analisar meu jogo": evolução visual publicada (deploy `6b55ec29`) e validada em produção, com os fluxos
>   de envio, modal, identificação e etapas travados por teste. Detalhes em `docs/checkpoints/UX1_0_CHECKPOINT.md`
>   §2.18 e `docs/ux1/UPLOAD_VISUAL_VALIDATION.md`.

> Atualização 2026-11-25:
>
> - `main` `d7f039c` + o PR de fechamento.
> - App publicado no bundle `index-D7xu1cH-`.
> - Fase visual em produção (`docs/ux1/VISUAL_SYSTEM.md`).
> - Q-21 em produção.
> - Experimento C validado tecnicamente.
> - Seletor sem SteamID (#375 e #377).
> - Aberto: #372 (R-07), bloqueado por governança. Detalhes em `docs/checkpoints/UX1_0_CHECKPOINT.md` §2.14.

- Projeto: CS2 PRO Hub (`GameProAcademy/cs2-pro-hub`)
- Fase 4.2: PM1, PM6, PM2, PM3, PM4 e **PM5 concluídos**; missão ativa: integração Steam/Valve (`docs/steam/STEAM_CHECKPOINT.md`)
- Produção: app de `eeffaa2e` (validação completa em `98d10f9c`); worker R5.8.31 (`584ea563`, `0c646583`)
- Última etapa: PM5 C6 (relatório `docs/pm5/PM5_REPORT.md`, #342 `10da2e7f`)
- Commit: `main` `462929e7` (#345)
- Bloqueios: nenhum. Limitações do PM5: importação FACEIT real e login por FACEIT não validados; benchmark indisponível; revisão mensal sem envio
- Arquivo central: este. Relatórios: `docs/pm1/`, `docs/pm6/PM6_FINAL_REPORT.md`, `docs/pm2/PM2_FINAL_REPORT.md`, `docs/pm3/PM3_REPORT.md`, `docs/pm4/PM4_REPORT.md`, `docs/pm5/PM5_REPORT.md`
- Não repetir: ver a tabela de retomada
