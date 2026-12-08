# `cs2.team-match-mvp.v1` — MVP do time por partida

Módulo: `src/lib/team/teamMatchMvp.ts` (puro, determinístico). Testes: `src/lib/team/__tests__/teamMvp.test.ts`.
Persistência: `team_match_mvp` (migration `20261208230000_team_t8_analytics.sql`), escrita só pelo servidor.

## Elegíveis

Membros reconhecidos na partida do time (T9) **com `match_metrics` oficial** (do próprio envio ou da distribuição G3, T10).

## Estados

| Estado                | Condição                                         |
| --------------------- | ------------------------------------------------ |
| `MVP`                 | ≥ 3 elegíveis com métricas                       |
| `PARTIAL`             | 2 elegíveis (o selo mostra a cobertura "n de t") |
| `INSUFFICIENT_SAMPLE` | < 2 elegíveis — sem MVP                          |

## Componentes (fonte oficial) e pesos

rating 0,25 · ADR 0,15 · KAST 0,12 · abertura líquida (first_kills − first_deaths) 0,12 · trade_kills 0,08 · clutch_wins 0,10 · utility_damage 0,06 · flash_assists 0,06 · kills em rounds ganhos (`round_players.kills` × rounds em que o lado do time venceu) 0,06.

## Normalização

Dentro da partida, entre os elegíveis: min–max por componente. Valor nulo fica fora do componente e o peso é redistribuído entre os demais componentes do jogador (NULL ≠ 0). Componente com o mesmo valor para todos dá 1 a todos (não separa ninguém).

## Desempate e motivos

Desempate: rating, depois ADR, depois id estável. Motivos exibidos: os 3 componentes de maior contribuição, com o valor real.

## Garantias

Não altera o CS2 PRO Score (pro-score-v1) e não é um score do time. Recalculado apenas quando o `input_digest` (sha-256 das entradas) muda.
