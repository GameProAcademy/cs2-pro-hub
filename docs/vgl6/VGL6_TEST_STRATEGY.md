# VGL 6.0 — Estratégia de testes

| Camada                | Arquivo                                          | Cobertura                                                                                                                                                                          |
| --------------------- | ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Agregador             | `src/lib/arsenal/__tests__/arsenal.test.ts` (12) | nomes, categorias, resolução de hit, perspectiva, team kill, suicídio/mundo, granada não é tiro, amostra mínima, destaques nulos, filtros, FACEIT não medido, feitos, determinismo |
| Wiring/i18n/whitelist | `src/lib/__tests__/vgl6.test.tsx` (6)            | nav, rota, aba, dashboard, painel público, duelo, migration INVOKER sem anon, chaves `vgl6.*` em 5 idiomas, whitelist sem oponente/IDs                                             |
| Regressão             | `ux15NavRoom.test.tsx`                           | abas da partida agora com `weapons`                                                                                                                                                |
| SQL                   | dry-run em produção (`RAISE EXCEPTION`)          | 398 kills, 1.189 linhas de uso, 147 ms / 59 ms                                                                                                                                     |
| Produção              | navegador embutido, 1440 e 375 px                | ver `VGL6_FINAL_VALIDATION.md`                                                                                                                                                     |

Falha conhecida apenas local: `uploadLifecycleConcurrency.integration` (exige PostgreSQL descartável; verde no CI).
