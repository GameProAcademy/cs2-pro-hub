# cs2.match-result.v1 — Evidências (auditoria de produção, 2026-11-29)

Banco Lovable Cloud, consultas somente leitura.

| Item                                          | Valor                                                                                                                                                       |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Partidas (`matches`)                          | 21, todas `data_source=demo`                                                                                                                                |
| Com `result`/`score_*`/`winner_team` gravados | 0 (Admission V3 L04 grava `null` de propósito)                                                                                                              |
| Com `round_players` (lado por round)          | 20                                                                                                                                                          |
| Rounds com `winner_side`                      | 100% nas 20; 1 partida parcial (`a7b27f16`) com 24/25 e sem lados                                                                                           |
| Rounds com `winnerEvidence`                   | 125 rounds em 6 partidas, todos `confirmed` (`game_state`); as demais são linhas legadas                                                                    |
| `win_reason`                                  | `unknown` em todas as partidas completas (não usado para decidir)                                                                                           |
| Decisão de integridade                        | 12 `MATCH_COMPLETED`; 8 sem decisão (anteriores ao contrato PM6); 1 parcial                                                                                 |
| Times por lado (SQL de auditoria)             | 18 partidas com elencos limpos; 1 com entrada tardia (`daef42da`, jogador entra no round 2 — tratado pelo union-find); 2 com prorrogação (30 rounds, 16–14) |

Resultados esperados pela regra:

- 12 partidas `MATCH_COMPLETED` → resultado `ROUND_DERIVED`;
- 8 partidas legadas → `INCOMPLETE` (fim não comprovado; o placar jogado aparece só no painel da partida);
- 1 partida parcial sem lados → `UNKNOWN`.
