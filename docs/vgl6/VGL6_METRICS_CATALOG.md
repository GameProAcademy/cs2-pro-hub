# VGL 6.0 — Catálogo de métricas (`arsenal-v1`)

| Métrica                             | Definição                                                                                           | Fonte              | Ausência                                         |
| ----------------------------------- | --------------------------------------------------------------------------------------------------- | ------------------ | ------------------------------------------------ |
| Tiros                               | `weapon_fire` do jogador, exceto granadas                                                           | round_events       | — se nenhuma partida demo                        |
| Kills por arma                      | `player_death` com ator = jogador, vítima inimiga                                                   | round_events       | kills sem arma contam em `killsUnidentified`     |
| Team kills                          | vítima do mesmo lado                                                                                | idem               | separadas, fora do ranking                       |
| HS / HS%                            | headshot nas kills da arma                                                                          | idem               | HS% null com 0 kills                             |
| Dano / eventos de dano              | `player_hurt` do jogador em inimigos                                                                | idem               | dano em aliados excluído e contado               |
| Dano por round (eficiência)         | dano da arma ÷ rounds em que causou dano                                                            | idem               | ranqueada só com ≥20 eventos de dano e ≥5 rounds |
| Kills por round                     | desempate da eficiência                                                                             | idem               | —                                                |
| Tendência                           | metades cronológicas, ≥5 rounds cada                                                                | idem               | sem tendência abaixo disso                       |
| Mortes por arma                     | `player_death` com vítima = jogador                                                                 | idem               | suicídio, mundo e team kill separados            |
| Oponente que mais me mata           | `nickname_snapshot` do ator                                                                         | match_participants | top 10                                           |
| Hitgroups                           | partes do corpo nas kills com hitgroup                                                              | idem               | exibe cobertura (n/total)                        |
| Distância                           | média, mediana, máxima; faixas <5, 5–15, 15–30, >30 m                                               | idem               | —                                                |
| Wallbang / no-scope / smoke / no ar | contagem com cobertura                                                                              | idem               | campo ausente ≠ falso                            |
| Multi-kills                         | rounds com 2, 3, 4, 5 kills                                                                         | idem               | —                                                |
| Feitos                              | mais kills em partida/round, mais HS, kill mais longa, mais dano, maior sequência, mais multi-kills | idem               | —                                                |

**Resolução de variante (`player_hurt`):** tiro no mesmo tick → nome não ambíguo → única variante usada pelo jogador na partida → senão `unresolvedHits` (nunca adivinhado). Grupos ambíguos: p250/cz75a, deagle/revolver, mp7/mp5sd.

**Fora do catálogo de propósito:** precisão (pellets e penetração distorcem), HS% como qualidade.
