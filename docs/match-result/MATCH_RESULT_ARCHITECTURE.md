# cs2.match-result.v1 — Arquitetura

```
match_rounds (winner_side + winnerEvidence + win_reason)   ┐
round_players (side por participante e round)              ├─ RPC match_result_inputs (SQL STABLE, SECURITY INVOKER, RLS owns_canonical_match)
match_participants (chaves próprias via internal_player_id) ┘                │  1 linha por partida, ≤ 200 ids
                                                                             ▼
demo_jobs.match_integrity (cs2.match-integrity.v1) ── integrityByMatch ──► matchResult() puro (src/lib/matchResult/matchResult.ts)
matches.result / score_* (oficial)                 ── official ─────────►        │
                                                                                 ▼
                                    loadPlayerOverview → shapeMatches → OverviewMatch.{result, resultStatus, score*, matchResult}
                                                                                 ▼
            Histórico · Sala da partida (painel + cabeçalho) · Dashboard (win rate) · Mapas · Raio-X · Perfil público · cards de partida
```

- **Sem segundo pipeline, sem tabela nova, sem cópia, sem reprocessamento.** Parser, worker, Railway, RAW/CANONICAL, Admission V3 e Match Integrity intactos.
- **Leitura defensiva:** se a RPC falhar, o overview usa os resultados gravados exatamente como antes.
- **Privacidade:** as chaves (SteamIDs) só existem no servidor durante o cálculo; `OverviewMatch.matchResult` carrega contagens, nunca chaves (teste dedicado).
- **Desempenho:** 1 chamada extra, em paralelo com a leitura de `matches`; dry-run em produção: 21 partidas, 62 ms, ~155 KB no servidor. Índices existentes cobrem todas as buscas.
- **Admission V3 / L04:** `matches.result` continua `null` para partidas L04 (nada é gravado). O resultado reconstruído é outra classe de dado, com proveniência própria `ROUND_DERIVED`. A matriz de liberação passa `match.winRate` e `match.result_and_score` de `UNAVAILABLE` para `PARTIAL` (L04 continua bloqueando o que não tem encerramento verificado).
- **AI Coach:** recebe `withStoredResultsOnly(overview)`. O contexto e o prompt do Coach descrevem o resultado como indisponível (L04); alimentá-lo com resultados reconstruídos contradiria esse texto, e mudá-lo seria mudança de prompt. Provider, modelo e prompts inalterados. Integração com o Coach = pendência que exige autorização.
- **Player DNA / Pro Score:** não leem resultado; inalterados.
- **FACEIT:** partidas importadas trazem resultado oficial (`OFFICIAL_SOURCE`); sem rounds, a reconstrução é `null` e nada é inventado. Com demo vinculada, divergência vira `CONFLICT`. Nenhuma partida é criada ou duplicada.
- **Gamers Club:** mesma governança (demo → integridade → rounds); sem fonte oficial integrada.
