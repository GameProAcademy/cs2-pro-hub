# VGLX — VGL UX/UI Evolution, Visual Polish & Production Release

Estado: **VALIDADO EM PRODUÇÃO** (2026-12-03). PR #501 merged → `main` `dd12a0c8`; deploy Lovable `db249864`.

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

## Produção (2026-12-03)

- Gates #501: 5/5 success em `c09cb62e` (incl. F553 e "Main required gates"); merge `dd12a0c8`; deploy `db249864`.
- VGL smoke (run 47063806495): 1ª tentativa falhou por timeout de carregamento (`main` não visível em 30 s, rota não identificada no log); rerun isolado **success**, `layoutFailures=[]` em 14 rotas × 7 larguras.
- Upload smoke (run 47065814965): 1ª tentativa falhou no login (60 s em `/login`, mesmo caminho que acabara de passar no VGL smoke); rerun **success**, sem escritas.
- Admin smoke (run 47066565704): **success** — `adminLanding=/admin`, `playerLanding=/dashboard`, gate do jogador intacto, `profileTabs=11`, `layoutFailures=[]`, `pageErrors=[]`.
- Chrome (conta de teste): dashboard (count-up termina no valor real, nota simples, sem LIMITADO/asterisco), Resumo (resultado detalhado por último e fechado), Duelos (balanço, 4 classes, 4 distâncias, limites por último e fechados), Mapa (calor, radar, setores com densidade, foco de rodada), Perfil (Gerenciar contas, 3 ícones, sem "bloqueado"/Central), Contas conectadas (GC + importação juntos), Raio-X (limites por último e fechados), Evolução (10 cards). Auditoria própria 14 rotas × 375/1440: sem overflow, sem texto < 12 px.

## Pendências

- Dono: remover os secrets temporários do Master Admin (Lovable e GitHub Actions) — não removidos pela sessão.
- As duas falhas transitórias de smoke não deixaram artefato com a rota/tela; se repetirem, coletar `error-context.md`.
