# VGLX — VGL UX/UI Evolution, Visual Polish & Production Release

Estado: **IMPLEMENTADO, NÃO VALIDADO** (PR #501 aberto; validação em produção pendente).

## Escopo entregue (PR #501, branch `vglx/ux-ui-evolution`, base `main` `e097d8ff`)

| Área              | O que mudou                                                                                                                                                                                                                            | Arquivos principais                                                                                                    |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Motion            | Stagger de página, reveal no viewport, count-up (Score, MetricCard), barras/anéis, gráficos lime padronizados desenhados ao entrar na tela, skeleton, `prefers-reduced-motion`                                                         | `src/lib/ui/motion.tsx`, `src/styles.css` (bloco VGLX), `TrendChart`, `ScoreHero`, `MetricCard`, `ChartCard`, `States` |
| Dashboard         | Estatística em destaque dentro do card Arsenal; coluna LIMITADO removida; asterisco → tooltip; nota de limitação em linguagem simples                                                                                                  | `RealData.tsx`, `Arsenal.tsx`, `ArsenalDashboard.tsx`                                                                  |
| Perfil            | Ícones de plataforma padronizados; GC "Vinculada/Não vinculada" (declarada ≠ verificada); botão "Gerenciar contas"; card Central de Integrações removido; hero sempre com mapa                                                         | `IdentitiesCard.tsx`, `ProfileHero.tsx`, `profile.tsx`                                                                 |
| Contas conectadas | Conta GC + importação no mesmo card; URL + Salvar na mesma linha (desktop)                                                                                                                                                             | `GamersClubAccountCard.tsx`, `connected-accounts.tsx`                                                                  |
| Partida           | Resumo reordenado (resultado detalhado por último, fechado); Rodadas: lista por último com ícone; Duelos: medidores, barras vencidos/perdidos, ícones, "O que não é medido" por último e fechado; Mortes: ícone; Utilitários: sem roxo | `RealMatchRoom.tsx`, `RealRounds.tsx`, `RealCombat.tsx`, `RealDeathReview.tsx`, `GameVisuals.tsx`                      |
| Mapas             | Tactical Map Intelligence: calor/pontos, legenda no mapa, setores (A1…) e densidade em palavras, chips camada/lado, foco de rodada, links para a rodada. Só células/pontos do motor; calibração intacta                                | `RealHeatmap.tsx`                                                                                                      |
| Raio-X / Evolução | Limites por último e fechados; métricas da janela em cards (valor, tendência, amostra, consistência; estatísticas em detalhes); `cs2.evolution.v1` intacto                                                                             | `RealXRay.tsx`, `RealEvolution.tsx`, `LimitsDisclosure.tsx`                                                            |
| Admin             | Login: Master Admin → `/admin` via `getAdminSessionProbe` (servidor); jogador → `/dashboard`; `returnTo` validado, nunca página de auth                                                                                                | `postLogin.ts`, `login.tsx`, `_authenticated/route.tsx`                                                                |

i18n: módulo `src/i18n/locales/vglx/*` (5 idiomas).

## Validação local

tsc 0 erros · eslint 0 erros · build OK · vitest 3805 passaram; 1 falha só de ambiente (`uploadLifecycleConcurrency.integration`, exige Postgres descartável).

## Pendente

Gates do #501 → merge → deploy Lovable → smokes (VGL, upload, admin; um de cada vez) → validação em Chrome → registrar aqui.
