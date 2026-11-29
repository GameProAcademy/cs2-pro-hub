# VGL 6.0 — Plano de implementação (executado)

1. **Leitura** — migration `20261129140000_vgl6_arsenal_reads.sql`: índice `round_events (match_id, event_type, actor_steam_id, tick)` e RPCs `arsenal_kill_rows` / `arsenal_usage_rows` (SQL STABLE, **SECURITY INVOKER** — a RLS `owns_canonical_match` continua valendo; REVOKE de PUBLIC/anon).
2. **Transporte** — `src/lib/arsenal/transport.ts`: pares (partida, chave do participante) apenas das próprias identidades; guarda IDOR para `matchId`; teto de 60 partidas; tuplas compactas.
3. **Agregador puro** — `src/lib/arsenal/arsenal.ts` (`arsenal-v1`), determinístico, roda no navegador para filtros instantâneos.
4. **Server functions** — `getMyArsenal`, `getMatchArsenal` (auth obrigatória, zod uuid).
5. **UI** — rota `/arsenal`, nav "Arsenal", aba "Armas" na partida, faixa no Dashboard, painel público e bloco no duelo.
6. **i18n** — ~170 chaves `vgl6.*` em pt-BR, en, es, fr, pt-PT.
7. **Testes, docs, PR, migration a partir da main, deploy, validação em produção.**

Sem segundo pipeline, sem cópia de dados, sem mudança no parser, worker, Railway, pro-score, DNA, AI Coach ou auth.
