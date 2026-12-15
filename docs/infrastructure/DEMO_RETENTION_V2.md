# Retenção de demos v2 — 6 h após o processamento bem-sucedido

Decisão do dono (2026-12-15, missão de migração da infraestrutura, §4): a DEM original completa fica no
armazenamento temporário por no máximo **6 horas após `finished_at` de um processamento bem-sucedido** (UTC) e
então entra no protocolo de exclusão **já existente** (G.6 `G6_VERIFIED_DELETE_ONLY`). Nenhum mecanismo paralelo.

## O que mudou

| Peça | Antes (v1) | Agora (v2) |
| --- | --- | --- |
| `guard_demo_retention_lifecycle` (trigger, autoridade do prazo) | processed: `finished_at + 24 h` | processed: `finished_at + 6 h`; failed/blocked 72 h e cancelled imediato inalterados |
| `evaluate_demo_deletion_gate` | processed com RAW/Canonical incompleto: retido sem prazo | retido para revisão até `finished_at + 72 h`, depois `ELIGIBLE_INCOMPLETE_HARD_LIMIT` (política explícita, sem retenção indefinida) |
| `get_demo_cleanup_authority` | `execution_enabled: false` | `execution_enabled: true`, `demo-retention-v2` |
| `DEMO_CLEANUP_EXECUTION_ENABLED` | `false` | `true` |
| `pipeline-cron` | não chamava a limpeza | chama `cleanupExpiredDemos(10)` isolado em try/catch |
| check `demo_jobs_retention_policy_version_check` | só v1 | v1 (histórico) e v2 |

Inalterados e reutilizados: claim `FOR UPDATE SKIP LOCKED` com token e expiração, verificação física de ausência
no Storage, `finish_demo_cleanup_verified`/`fail_demo_cleanup`, bloqueio de retry após exclusão (`DEMO_EXPIRED`) e
durante claim (`DEMO_CLEANUP_IN_PROGRESS`), ownership do caminho. Só o objeto DEM é removido; partidas, métricas,
RAW, Canonical, DNA e as linhas de job/upload (com hashes) nunca são tocados.

## Retry

O prazo conta da conclusão bem-sucedida. Um retry só existe antes da conclusão (o job volta a `pending` e o
trigger zera o prazo); depois que a DEM é excluída, qualquer retry é recusado (`DEMO_EXPIRED`). O prazo de 6 h
não é reiniciado por tentativas de exclusão: `fail_demo_cleanup` libera o claim e a próxima execução do cron
tenta de novo sobre o mesmo `retain_until`.

## Evidência (15/12/2026)

Teste executado sobre uma **cópia restaurada da produção** (export nativo do Lovable de 14:29 UTC, restaurado em
PostgreSQL 18.7 local descartável; 173 tabelas com contagens idênticas à origem), aplicando esta migration:

| Caso | Resultado |
| --- | --- |
| Migration aplicada atomicamente | OK; 38 processed → `finished_at + 6 h`; 18 failed e 12 blocked → `+ 72 h`; todos v2 |
| S1 processed a 6 h − 1 min | `RETENTION_ACTIVE` |
| S2 processed a 6 h + 1 s | `ELIGIBLE` |
| S3 prazo = `finished_at + 6 h` (não upload) | true |
| S4 job em processamento | `JOB_NOT_TERMINAL`, prazo nulo |
| S5 dois workers concorrentes | 25 + 25 claims, sobreposição 0 |
| S6 exclusão verificada | marcada, claim liberado |
| S7 segunda conclusão com token antigo | recusada (idempotente) |
| S8 gate após exclusão | `ALREADY_VERIFIED` |
| S9 arquivo inexistente | `already_absent` registrado |
| S10 falha temporária de Storage | não marca exclusão, claim liberado, erro registrado, volta a `ELIGIBLE` |
| S11 retry/reprocessamento após exclusão | `ERROR: DEMO_EXPIRED` |
| S12 reinício durante claim ativo | `ERROR: DEMO_CLEANUP_IN_PROGRESS` |
| S13 processed com RAW incompleto > 72 h | `ELIGIBLE_INCOMPLETE_HARD_LIMIT` |
| S14 processed com Canonical incompleto a 10 h | retido (`CANONICAL_PERSISTENCE_INCOMPLETE`) |
| S15 failed a 7 h | `RETENTION_ACTIVE` (janela de 72 h) |
| S16 colunas de prazo | `timestamptz` (UTC) |
| S17 dados analíticos após exclusões | partidas, métricas, round_events, RAW, match_sources, DNA, uploads e jobs inalterados |

Impacto esperado ao ativar em produção (inventário de 15/12): 67 jobs elegíveis (inclui as demos de teste
antigas, por decisão do dono), 57 objetos `.dem` no bucket `demos`; jobs sem objeto terminam como
`already_absent`. O `.dem` de `r5-forensic-staging` não é rastreado por `demo_jobs` e é tratado à parte.
