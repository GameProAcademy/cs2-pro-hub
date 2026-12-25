# CS2 PRO Data Layer Recovery: overview

**Scope:**
- Lovable Cloud PostgreSQL 17.6
- private Storage (`demos`, `cs2-raw-evidence`, …)
- PGMQ `demo_parse` (pgmq 1.5.1)
- `demo_jobs` and their links to Storage and results

**Architecture (unchanged by this work):** `.dem → TUS/private bucket demos → demo_jobs + PGMQ demo_parse → Railway worker (demoparser2 0.42.2) → RAW/HOT → CANONICAL → Metrics → UI`

## What protects what today

| Asset | Protection today | Verified? |
| --- | --- | --- |
| Database | Lovable daily backup, about 14 days (documented) | No: panel only (A2) |
| Database outside Lovable | none | — |
| Demo files | none outside Storage | — |
| Integrity metadata (SHA-256, sizes, paths) | in the database | yes: consistent today |
| Queue and jobs | in the database (same snapshot) | lab: yes |
| Worker | Backup & Recovery 1.0 (#619) | yes |

## What this mission adds (branch `feat/data-layer-backup-recovery-1-0`, Draft #625)

### Tooling: `tools/data-layer-recovery/dlr.py` (standard library only)

- **`compose`** prints read-only inventory SQL, the same for production and copies.
- **`ingest` / `inventory`** save structural fingerprints and row counts.
- **`archive-manifest` / `verify-archive`** record and check size, SHA-256 and table of contents of an export.
- **`restore`** does a verified restore into an empty local database. pg_cron jobs and pg_net queues are never loaded.
- **`pgmq-repair`** fixes what a logical dump loses: queue registration, sequence position, owner.
- **`compare`** checks structure (strict / platform / normalised) and row counts.
- **`reconcile`** reports `demo_jobs` ↔ PGMQ ↔ Storage consistency, with proposals only.
- **`storage-check`** verifies files against `demo_sha256` and sizes.

### Laboratory

`lab/run_lab.sh` with the CI workflow `data-layer-recovery-lab.yml`: synthetic, isolated, `--network none`, weekly and on PR.

### Tests

21 unit tests; the lab makes 23 assertions.

### Documents

| Document | Contents |
| --- | --- |
| `DATABASE_INVENTORY.md` | production facts and fingerprints |
| `DATABASE_BACKUP_RUNBOOK.md`, `DATABASE_RESTORE_RUNBOOK.md` | database export and restore |
| `STORAGE_RETENTION_POLICY.md` | storage audit and the A/B choice |
| `STORAGE_BACKUP_RUNBOOK.md`, `STORAGE_RESTORE_RUNBOOK.md` | storage copy and restore |
| `PGMQ_RECOVERY_RUNBOOK.md`, `DEMO_JOBS_RECONCILIATION.md` | queue and jobs |
| `INTEGRATED_DISASTER_RECOVERY.md` | order of operations |
| `RPO_RTO_MEASUREMENTS.md` | measured versus estimated |
| `RESTORE_VALIDATION_REPORT.md` | lab evidence |
| `SECURITY_AND_PRIVACY_AUDIT.md` | every live action and the risk matrix |
| `OWNER_ACTIONS.md` | what only the owner can do |
| `DATA_LAYER_RECOVERY_CHECKPOINT.md` | status |

## Status

**PARTIAL.** The procedure is proven in an isolated laboratory that reproduces production's versions and PGMQ layout. It is not yet proven on a real Lovable export, and no independent copy of the database or the demo files exists. Both need the owner (A2, A3).

## Evidence matrix (Phase A)

| Item | Real state | Evidence | Risk | Action needed |
| --- | --- | --- | --- | --- |
| PostgreSQL version / extensions | 17.6; pgmq 1.5.1, pg_cron 1.6.4, pg_net 0.20.4, vault 0.3.1 | read-only catalog, `DATABASE_INVENTORY.md` §1 | — | — |
| Daily backups | documented: 1 per day, about 14 days, no PITR | Lovable docs | unverified | A2 step 1 |
| Independent copy | none | no export recorded | project loss = data loss | A2 |
| Schema reproducible from Git | not exactly: 36 functions, 1 constraint | bucketed fingerprint comparison | rebuild ≠ production | restore from an export, not from migrations |
| Migration ledger | 271 versions; 11 repository versions missing but applied | ledger vs objects | misleading version checks | compare objects (`dlr.py compare`) |
| pg_cron | 11 active jobs, one every minute calls the pipeline with a stored secret | `cron.job` names, schedules, md5 | restored copy calling production | the tool excludes them |
| PGMQ | `demo_parse`, 0 live, 134 archived, sequence 143; meta and sequence are extension members | catalog | a restore loses registration and position | `pgmq-repair` |
| `demo_jobs` | 67: processed 37, failed 18, blocked 11, cancelled 1; 0 in flight | aggregates | — | `reconcile` after any restore |
| Storage ↔ database | 55/55 referenced, 0 orphans, 0 missing, 0 size mismatches | aggregates | — | — |
| Storage copy | none | — | demo loss | A3 |
| Retention | 43/55 demos (14.0 GB) eligible for deletion; no cleanup cron | `evaluate_demo_deletion_gate` (STABLE) | irreversible by design | A5.3 |
| Role and database settings | `pgrst.db_pre_request`, `app.settings.jwt_exp`, … not in exports | keys only | security check lost after a restore | post-restore step 4.1 |
