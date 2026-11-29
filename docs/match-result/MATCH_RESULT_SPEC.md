# cs2.match-result.v1 — Especificação

Estado: IMPLEMENTADO (ver `MATCH_RESULT_PRODUCTION_REPORT.md` para produção).

## Contrato (`src/lib/matchResult/matchResult.ts`)

| Campo                         | Significado                                                                                                     |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `version`                     | `cs2.match-result.v1`                                                                                           |
| `status`                      | `WIN` · `LOSS` · `DRAW` · `UNKNOWN` · `INCOMPLETE` · `CONFLICT`                                                 |
| `source`                      | `OFFICIAL_SOURCE` · `DEMO_OFFICIAL` · `ROUND_DERIVED` · `UNKNOWN` · `CONFLICT`                                  |
| `confidence`                  | `HIGH` (todos os vencedores com evidência confirmada) · `MEDIUM` (registros legados ou placar parcial) · `NONE` |
| `playerResult`                | `win`/`loss`/`draw` só quando decidido; senão `null`                                                            |
| `teamScore` / `opponentScore` | placar do ponto de vista do jogador; `null` se não decidido                                                     |
| `scoreExact`                  | `false` quando há rounds sem vencedor confirmado que não mudam o resultado                                      |
| `tally`                       | rounds `total`, `won`, `lost`, `unresolved`, `legacy` (exibido mesmo sem resultado)                             |
| `endReason`                   | `NORMAL` · `SURRENDER` · `null` (não verificado)                                                                |
| `integrityStatus`             | estado `cs2.match-integrity.v1` da partida                                                                      |
| `overtimeRounds`              | rounds além de 24 (descritivo; nunca usado para decidir)                                                        |
| `derived`                     | a reconstrução por rounds, mantida como checagem independente quando há resultado oficial                       |
| `reasons`                     | motivos padronizados (ver tabela abaixo)                                                                        |

`DRAW` ≠ `UNKNOWN`: empate exige encerramento oficial comprovado e placar igual sem rounds pendentes. `INCOMPLETE` = encerramento não comprovado. `CONFLICT` = evidências divergentes.

## Regras de decisão

1. **Times por SteamID, não por lado.** Dois participantes são da mesma equipe quando estiveram do mesmo lado no mesmo round (union-find, fechamento transitivo). Cobre troca de lados, entradas tardias, substituições e desconexões. Nomes nunca são comparados.
2. **Round elegível** = vencedor de `determinedWinnerSide` (round-winner-evidence-v1: só `confirmed`; linhas legadas usam o `winner_side` gravado) **e** lado identificável da equipe do jogador. O resto é `unresolved` — nunca vitória nem derrota.
3. **Integridade reutilizada** (`demo_jobs.match_integrity`, PM6):
   - sem decisão (partida anterior ao contrato) → `INCOMPLETE` (`end_not_verified`);
   - não elegível → `INCOMPLETE`;
   - rounds persistidos ≠ `validRounds` → `UNKNOWN` (`round_count_mismatch`).
4. **Fim NORMAL:** mais rounds vence; igual = `DRAW`. Com rounds pendentes, decide só se `margem > pendentes` (placar parcial, `MEDIUM`); senão `INCOMPLETE`. Empate com pendentes nunca é empate.
5. **SURRENDER:** vence a equipe que venceu o round final (o round da rendição), qualquer que seja o placar jogado. Motivo `t_surrender`/`ct_surrender` que contradiz esse vencedor → `CONFLICT`. Último round sem vencedor → `UNKNOWN`. Nenhum round não jogado é criado.
6. **Hierarquia:** resultado oficial (`matches.result`: fonte externa = `OFFICIAL_SOURCE`; demo = `DEMO_OFFICIAL`) > reconstrução por rounds > desconhecido. Oficial e reconstrução decidida divergentes (resultado ou placar exato) → `CONFLICT`, com as duas evidências guardadas.
7. **Roster inseparável** (a equipe do jogador aparece nos dois lados de um round) → `CONFLICT` (`roster_inconsistent`). Duas chaves próprias em equipes diferentes → `CONFLICT` (`player_in_both_teams`).

## Regras competitivas (pesquisadas, não assumidas)

- MR12: 12 rounds por lado, 13 vence, troca após o round 12.
- Competitive: 12–12 termina empatado (sem prorrogação).
- Premier: uma prorrogação MR3 (6 rounds, primeiro a 4); 15–15 termina empatado.
- Torneios: prorrogações MR3 até haver vencedor.
- Wingman: MR8; servidores próprios configuram `mp_maxrounds`, `mp_overtime_*`.

Conclusão: nenhuma regra universal decide o resultado. O motor **não** usa 13 rounds nem 12–12 para decidir; usa o encerramento oficial comprovado pelo contrato de integridade e a contagem dos rounds. Fontes: steamanalyst.com/guides/how-many-rounds-cs2, csdb.gg/guides/how-many-rounds-cs2, prosettings.net/blog/cs2-premier-mode-explained, dmarket.com/blog/mr12-in-cs2, blog.cs2.ad (cvars).

## Motivos (`reasons`)

`no_rounds`, `player_not_in_rounds`, `player_in_both_teams`, `roster_inconsistent`, `end_not_verified`, `integrity_not_eligible`, `round_count_mismatch`, `unresolved_rounds_could_change_result`, `partial_score`, `legacy_winner_records`, `surrender_winner_unknown`, `surrender_reason_contradicts_winner`, `official_differs_from_rounds` — todos traduzidos em `mr.reason.*` nos 5 idiomas.
