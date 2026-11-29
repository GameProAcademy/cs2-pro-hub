# VGL 6.0 — Governança de dados

- **Fonte única:** `round_events` canônico do parser, lido por RPC SECURITY INVOKER. Sem nova tabela, sem cópia, sem reprocessamento.
- **Autorização:** RLS `owns_canonical_match` vale nas RPCs; `anon` não executa; `getMatchArsenal` recusa partida que não seja do usuário (IDOR).
- **Perspectiva:** só chaves de participante das próprias identidades (`ownPlayerIds` → `ownParticipantKeys`). Dados de outros jogadores nunca viram dados do dono.
- **FACEIT:** partidas importadas não têm eventos → contadas como NÃO MEDIDO; nunca sobrescrevem nem completam métricas de demo.
- **Perfil público:** `publicWeaponIdentity` é whitelist — nomes de arma, contagens e taxas agregadas. Sem oponentes, sem IDs de partida, sem eventos, sem mapa/datas. Calculado com service role restrito às chaves do dono; falha → `null`.
- **Duelo público:** compara só métricas do mesmo método; sem veredito "melhor" entre armas diferentes.
- **NULL ≠ ZERO** em todo o agregador e UI.
