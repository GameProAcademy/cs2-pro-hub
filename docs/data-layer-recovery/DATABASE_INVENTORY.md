# Production database inventory (Lovable Cloud), read-only, 2026-12-12

## How this was taken

**Source.** Lovable Cloud project `91478977-16c3-4839-ae28-6796024bcfc9` (stack: Supabase).

**Method.** Every query was a `SELECT` against the catalog plus aggregate counts. They ran through the read-only query tool between 2026-12-12T01:40Z and 01:55Z. No table data was read and no personal value was printed.

**Session note.** The session reported `transaction_read_only = off` as role `postgres`. The tool *could* write. Read-only behaviour was a discipline, not an enforcement.

**Reproducing it.** The structural part is reproducible with:

```bash
python3 tools/data-layer-recovery/dlr.py compose summary    # paste into a read-only SQL session
python3 tools/data-layer-recovery/dlr.py compose rowcounts
```

Classes used below: **CONFIRMED** (read now from the live database), **DOCUMENTED ONLY** (stated by Lovable documentation, not verifiable from SQL), **BLOCKED** (needs the owner's panel), **NOT AVAILABLE**.

## 1. Server and extensions — CONFIRMED

### Server

| Item | Value |
| --- | --- |
| PostgreSQL | **17.6** (`server_version_num` 170006) |
| Database size | 187,747,475 B (179 MB) |
| Schemas (excluding `pg_*` / `information_schema`) | 14 in the summary query. The first count said 12; the difference is `pgbouncer` plus `graphql_public` counting. |

### Extensions

| Extension | Version | Schema | Recovery relevance |
| --- | --- | --- | --- |
| pgmq | **1.5.1** | pgmq | Queue `demo_parse` |
| pg_cron | 1.6.4 | pg_catalog | 11 active jobs, see §5 |
| pg_net | 0.20.4 | public | Outbound HTTP from SQL |
| supabase_vault | 0.3.1 | vault | Secrets, encrypted per project: not portable |
| pgcrypto | 1.3 | extensions | — |
| uuid-ossp | 1.1 | extensions | — |
| pg_stat_statements | 1.11 | extensions | — |
| plpgsql | 1.0 | pg_catalog | — |

## 2. Objects per schema — CONFIRMED

| Schema | Tables | Functions | Triggers | Policies | RLS-enabled tables |
| --- | --- | --- | --- | --- | --- |
| public | 144 | 318 | 83 | 236 | 144 (all) |
| storage | 10 | 24 | 11 | 14 | 10 |
| auth | 27 | 4 | 1 | 0 | 16 |
| pgmq | 3 | 40 | 0 | 0 | 0 |
| realtime | 12 | 19 | 1 | 2 | 1 |
| cron | 2 | 7 | 1 | 2 | 2 |
| net | 2 | 12 | 0 | 0 | 0 |
| vault | 1 | 5 | 0 | 0 | 0 |
| private | 1 | 0 | 0 | 0 | 0 |
| supabase_migrations | 1 | 0 | 0 | 0 | 0 |
| extensions | 0 (2 views) | 55 | 0 | 0 | 0 |
| graphql / graphql_public / pgbouncer | 0 | 0 / 1 / 1 | 0 | 0 | 0 |

`public` also has 1 view, 14 sequences, 412 indexes, 1,001 constraints and 23 types.

## 3. Structural fingerprint

Scope: `public`, `pgmq`, `private`, `storage`. Source: `tools/data-layer-recovery/sql/objects.sql`, final version (commit `58f3cf50`). Taken read-only on 2026-12-12T02:38Z.

Session `search_path` was `"$user", public, extensions`. The local tool uses the same value, because catalog definitions omit schemas that are on the search path.

| Category | Objects | Digest |
| --- | --- | --- |
| constraint | 1030 | `943b7902235269e5f961909d16843e04` |
| function | 342 | `fbbd6f702ed994672cc5949e14091bed` |
| function_grant | 342 | `591f9203b834beccaaf0a260be0c9b69` |
| grant | 157 | `269112be6f28e445df70de57e874425f` |
| index | 441 | `9b791e5e6864e8e6310828751fca27de` |
| policy | 250 | `072037f6deb3176126b7b6f635eb7442` |
| queue | 2 | `76a366ae0e095fd868ebf4072bc966a6` |
| sequence | 15 | `36116fde70f46cb0950cf2e116a08015` |
| table | 156 | `4784b7f457e97ed4138c45c10c2906ee` |
| trigger | 94 | `10e142e33f5a97d5f4e78699519c66ae` |
| type | 24 | `5e975f64a152ba9023a0c46f1da3d35f` |
| view | 1 | `543a5e6b80f1fbcc1f0c305c6e9eb34e` |

**PGMQ state.** `q_demo_parse_msg_id_seq` last value **143**. `pgmq.meta` and this sequence are **extension members**. `q_demo_parse` and `a_demo_parse` are not. Everything is owned by `postgres`.

**Roles and settings (keys only, values not read).** None of these are carried by a `pg_dump` archive (see `DATABASE_BACKUP_RUNBOOK.md` §2).

| Scope | Keys |
| --- | --- |
| Database `postgres` | `app.settings.jwt_exp`, `idle_in_transaction_session_timeout` |
| `authenticator` | `pgrst.db_pre_request`, `session_preload_libraries`, `statement_timeout`, `lock_timeout` |
| `anon`, `authenticated` | `statement_timeout` |
| `postgres` | `search_path` |
| Platform roles | their own `search_path` / `log_statement` |

**Repository migrations against production, object by object.** The comparison was done read-only and bucketed, so only hashes left production.

Equal:
- `public` tables (144), indexes (412), policies (236), triggers (83), sequences (14), types (23), view (1);
- the PGMQ queue tables;
- every `pgmq` and `private` object.

Different:
- **36 of 318 public functions** (bodies), listed in `DATABASE_BACKUP_RUNBOOK.md` §4. None is a queue or claim function. `evaluate_demo_deletion_gate` and `verify_pipeline_cron_secret` are among them.
- **1 constraint**, `coach_preferences_preferred_name_check`.
- **Table grants**, by Lovable's `sandbox_exec` role only.
- The `storage` schema (platform version).

## 4. Migrations — CONFIRMED, with a finding

| Item | Value |
| --- | --- |
| `supabase_migrations.schema_migrations` | 271 versions |
| First version | 20260903012041 |
| Last version | 20261211150000 |
| Versions md5 | `f3cdfa1f648f86b9d3187b4cec63a148` |
| Repository (`main` `df3960fa`) | 279 files |

**Finding M1: the version ledger does not identify the schema.**

There are 11 repository migrations whose version is **not** in production's ledger:
- `20260913183000`
- `20260919110000`
- `20260922073800`
- `20260926070000`
- `20261005090000`
- `20261006120000`
- `20261011120000` (recovery protocol)
- `20261011130000`
- `20261011140000`
- `20261014200000`
- `20261125193500`

Production also has 3 ledger versions with no repository file:
- `20260905180743`
- `20260923011134`
- `20260923011214`

Each holds one statement and has a UUID name.

The objects the "missing" migrations create **do exist** in production. These include:
- `public.demo_job_dispatch_closures`
- `public.abandon_demo_parse_dispatch` and `public.close_demo_parse_dispatch`
- `demo_jobs.delivery_count`
- `private.pipeline_scheduler_secret`
- `public.verify_pipeline_cron_secret`
- the `raw_evidence` indexes

So these changes were applied under other version stamps. The ledger therefore can neither prove nor refute which migrations a restored database contains; only an object-level comparison can.

## 5. Scheduled jobs (pg_cron) — CONFIRMED

There are 11 active jobs. Commands were **not** read, only their md5.

- **Every minute:** `cs2-demo-pipeline`, `notification-campaigns`, `team-change-dispatch`.
- **Hourly:** `account-lifecycle`, `team-retention`, `team-retention-media`.
- **Every 10 minutes:** `marketing-sync`.
- **Daily:** `account-network-retention`, `marketing-sync-retention`, `notification-retention`, `security-events-retention`.

**Finding C1.** A logical export carries these jobs and the scheduler secret (`private.pipeline_scheduler_secret`, 1 row). If a copy is restored into a database where pg_cron runs, `cs2-demo-pipeline` would start calling the pipeline endpoint every minute from the copy. The restore tool therefore never restores `cron.job` / `cron.job_run_details` data or the `net` request queues (`DATABASE_RESTORE_RUNBOOK.md` §3).

## 6. Row counts — CONFIRMED (aggregates only)

Data-layer tables:

| Table | Rows |
| --- | --- |
| `public.uploads` | 71 |
| `public.demo_jobs` | 67 |
| `public.demo_job_dispatch_closures` | 7 |
| `public.demo_job_dispatch_failures` | 5 |
| `public.matches` | 25 |
| `public.match_sources` | 25 |
| `public.match_participants` | 250 |
| `public.match_rounds` | 524 |
| `public.round_events` | 107,436 |
| `public.round_players` | 4,989 |
| `public.match_metrics` | 26 |
| `public.raw_evidence_artifacts` | 53 |
| `public.raw_evidence_chunks` | 4,685 |
| `public.h3e91_execution_evidence_ledger` | 332 |
| `pgmq.q_demo_parse` | 0 |
| `pgmq.a_demo_parse` | 134 |
| `pgmq.meta` | 1 |

There are counts for 148 tables in `public` / `pgmq` / `private`. They are kept with the inventory taken for a drill and are not committed here. Per-table counts of account and personal tables are deliberately not published in this public repository.

## 7. Backups and export — DOCUMENTED ONLY / BLOCKED

| Item | Status | Source |
| --- | --- | --- |
| Automatic backup: one per day, kept about 14 days, restore to a daily point only (no PITR) | DOCUMENTED ONLY | Lovable docs, "Database backups" |
| Restore replaces the **same** project's database, cannot be undone, and reverts the schema too | DOCUMENTED ONLY | same |
| Backups do not include Storage files | DOCUMENTED ONLY | same |
| Export | DOCUMENTED ONLY | same |
| Backups enabled, last backup time, list of restore points | **BLOCKED**: visible only in the panel (More → Database → Manage → Backups) | owner action A2 |
| PITR | NOT AVAILABLE (documented: daily granularity) | — |
| Direct `pg_dump` connection | NOT AVAILABLE: no database credentials are exposed for Lovable Cloud; the export button is the supported path | Lovable docs |

Export details, as documented:
- Full database, structure and data, **including auth accounts and password hashes**.
- Format: a compressed PostgreSQL archive for `pg_restore`.
- Size limits: up to a 15 GB database and a 5 GB file.
- Frequency: one export per 24 h.
- The export is **saved into the project's own Storage** and emailed.
- Not included: storage files, edge function code, secrets, auth provider settings, API keys.

**Consequence.** Producing a real backup copy writes an object into production Storage. That makes it an owner action (A2), not something this mission may do.
