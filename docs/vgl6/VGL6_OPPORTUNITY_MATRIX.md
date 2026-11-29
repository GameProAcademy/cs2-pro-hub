# VGL 6.0 — Matriz de oportunidades (Arsenal e estatísticas)

Estados: CONFIRMADO (dado auditado em produção) · NÃO MEDIDO · FUTURO.

## Baseline auditada (round_events, produção, 2026-11-29)

| Fonte               | Cobertura                                                            |
| ------------------- | -------------------------------------------------------------------- |
| `player_death`      | 3.022 kills em 21 partidas; arma 100%, distância 100%, headshot 100% |
| hitgroup            | 1.828/3.022 (60%) — mostrado com cobertura, nunca extrapolado        |
| thru_smoke / in_air | 1.847/3.022 (61%) — idem                                             |
| wallbang / noscope  | 100%                                                                 |
| `weapon_fire`       | 64.629 eventos, 26.082 sem ator (descartados, não atribuídos)        |
| `player_hurt`       | ~64% com tiro no mesmo tick (resolução de variante M4A1-S/USP-S)     |
| Suicídio / mundo    | 10 / 3 — separados, nunca somados a "armas que me mataram"           |
| Partidas FACEIT     | sem eventos → NÃO MEDIDO (nunca zero)                                |

## Pesquisa de mercado e comunidade

| Referência                                            | O que mostra                                                                                   | Decisão VGL 6.0                                                           |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Leetify — recaps 2025 (leetify.com/2025)              | kills e mortes por arma, kills de estilo (wallbang, no ar, faca, zeus), team kills, dano de HE | Adotado: ranking por arma, mortes por arma, kills especiais com cobertura |
| btrams.substack.com — "Exploring headshot percentage" | HS% descreve estilo, não qualidade                                                             | HS% é descritivo, fora da eficiência                                      |
| nomiun.substack.com — definições de precisão          | precisão depende de definição                                                                  | Precisão NÃO exibida                                                      |
| Fórum Xonotic — precisão com pellets                  | escopetas distorcem precisão                                                                   | Confirma a exclusão da precisão                                           |
| 2-28-4-76.sslip.io/g/cs2                              | "letalidade por arma em vez de precisão"                                                       | Eficiência = dano por round com a arma                                    |

## Matriz

| Oportunidade                                                                 | Dado                                           | Estado                               |
| ---------------------------------------------------------------------------- | ---------------------------------------------- | ------------------------------------ |
| Página Arsenal (8 destaques, ranking, pistolas, o que me mata, curiosidades) | kills/hurt/fire                                | ENTREGUE                             |
| Aba Armas na partida                                                         | idem, por partida                              | ENTREGUE                             |
| Mira (hitgroups)                                                             | hitgroup 60%                                   | ENTREGUE com cobertura               |
| Distância e faixas                                                           | 100%                                           | ENTREGUE                             |
| Wallbang / no-scope / smoke / no ar                                          | 61–100%                                        | ENTREGUE com cobertura               |
| Multi-kills, rounds com/sem kill, lado, mapa                                 | kills + rounds                                 | ENTREGUE                             |
| Clutches, utilitária, economia, sobrevivência                                | motores existentes (/rounds, /utility, /duels) | REUSO por link, sem duplicar         |
| Identidade de armamento pública                                              | agregados whitelisted                          | ENTREGUE                             |
| Precisão por arma                                                            | pellets/penetração                             | NÃO EXIBIR (metodologicamente fraco) |
| Contexto do Arsenal no AI Coach                                              | exigiria mexer em prompt                       | FUTURO (regra imutável)              |
| Arsenal de partidas FACEIT                                                   | sem eventos                                    | NÃO MEDIDO                           |
