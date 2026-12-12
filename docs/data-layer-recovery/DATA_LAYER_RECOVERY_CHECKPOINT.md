# Data Layer Backup & Recovery 1.0: checkpoint

> Resume here. The real GitHub, Railway and Lovable state always wins over this file. Verify it before continuing.

| Item | Value |
| --- | --- |
| Mission | CS2 PRO DATA LAYER BACKUP & RECOVERY 1.0 |
| Branch / PR | `feat/data-layer-backup-recovery-1-0` from `main` `df3960fa` / **Draft #625** |
| Related | #619 (worker Backup & Recovery 1.0, Draft, not merged). No code dependency: #625 is based on `main` and only refers to #619's documents. |
| Production touched | **No**. Lovable read-only `SELECT`s only (`SECURITY_AND_PRIVACY_AUDIT.md` §1); Railway untouched; no export |
| Lab | CI "Data Layer Recovery Lab": 23/23 PASS on `f398497f` (run 48920704521). A2 scripts proven on the synthetic archive (run 48924800210 and later). |
| **A2 (real export)** | **BLOCKED: waiting for the owner** to generate and download the export. Nothing real has been exported, verified or restored. Owner path is now one command: `a2/autopilot.py run` (`A2_AUTOPILOT_USER_GUIDE.md`); LAB run green in CI 48931692371. |
| Migration readiness | **PREPARED, not migrated** (`SUPABASE_MIGRATION_READINESS.md`, `SUPABASE_MIGRATION_PLAN.md`, `SUPABASE_MIGRATION_VALIDATION.md`). No project created, no cost accepted. |
| **Overall status** | **PARTIAL** |

## Classification

| Component | Status | Evidence | Remaining risk |
| --- | --- | --- | --- |
| PostgreSQL backup | **BLOCKED** (A2) | L1 is documented only: panel not visible to tools. L2 was never taken. Tooling (inventory, manifest, verify) is proven in the lab. | No independent copy exists today |
| PostgreSQL restore | **PARTIAL** | Procedure PASS twice in the lab on a migrations-built 17.6 / pgmq 1.5.1 database with production's PGMQ layout. A real export has not been restored (A2). | Unknown export-specific issues; settings to reapply |
| Storage backup | **BLOCKED** (A3/A4) | No copy exists. The policy choice is the owner's. | Loss of demo files no player keeps |
| Storage restore | **NOT TESTED** (production) | Integrity tooling PASS on synthetic files; the production integrity aggregates are clean (0 orphans, 0 missing, 0 size mismatches) | — |
| PGMQ recovery | **PASS WITH DOCUMENTED LIMITATIONS** | Plain restore loses the registration, sequence position and owner. `pgmq-repair` fixes them. Probes 12/12 and 22/22 on the restored copy. | Lab only, not on a real export |
| demo_jobs reconciliation | **PASS WITH DOCUMENTED LIMITATIONS** | Every anomaly class detected before and after restore; official actions leave no duplicates | Gap: a pending job without a message needs a reviewed migration (A5.1) |
| Integrated recovery | **PARTIAL** | Full E4 order executed in the lab (database + synthetic storage + jobs + queue + worker loop) | Not on production data |
| Security | **PASS WITH DOCUMENTED LIMITATIONS** | No write, secret, dump or personal data; lab without network | One CI log shows the local stack's public development JWT default (fixed); the audit tool's session could write |
| RPO | **NOT TESTED** | Documented: L1 24 h (unverified). Independent copy: unbounded until A2. | — |
| RTO | **PARTIAL** | Lab measured (seconds); production estimated 30–60 min plus export lead time | Needs the A2 drill timings |

**Not READY.** The database backup and the Storage copy are BLOCKED on owner actions, and no real backup has been restored.

## A2 progress

| Step | Status |
| --- | --- |
| Phase 0: PR audit, export order fixed (nothing is deleted), CI evidence reconciled | done |
| Phase 1: tool reviewed and extended for real exports; READ ONLY guard; 29 unit tests | done |
| Phase 2–3: owner guide, manifest and two-copy procedure | ready, **not executed** |
| Phase 4–9: real restore, comparison, reconciliation, probes, negative tests, RPO/RTO | scripts ready and proven on the synthetic archive; **waiting for the export** |
| Phase 10: M1 investigation | done (`M1_MIGRATION_LEDGER_INVESTIGATION.md`) |

## Key findings

1. **M1.** The migration ledger (271) does not identify the schema. 11 repository migrations are absent from it, yet applied. Object comparison: 36/318 functions and 1 constraint differ.
   - 32 differ only in comments or whitespace;
   - 1 differs in attributes;
   - **3 are real code differences never committed:** `save_player_profile`, `apply_board_ops`, `verify_pipeline_cron_secret`.

   The queue and claim functions are identical. Re-applying the 11 versions would replace the production cron authentication function.
2. **Q1.** A logical dump does not carry `pgmq.meta` or the queue's sequence position (extension members). The fix is `pgmq-repair`.
3. **C1.** An export carries 11 active pg_cron jobs and the scheduler secret. A careless restore would call production. The tool excludes them.
4. **R1.** Role and database settings are not in an export. `authenticator`'s `pgrst.db_pre_request` (the session check) must be reapplied after a restore.
5. **S2.** 43/55 stored demos (14.0 GB) are already eligible for deletion under `demo-retention-v1`. No cleanup job was found in pg_cron.
6. **S1.** Buckets `demos`, `cs2-raw-evidence` and `avatars` are not defined in migrations. Their settings are recorded in `STORAGE_RETENTION_POLICY.md` §1.

## Owner actions

`OWNER_ACTIONS.md`: A1 (Railway variables), A2 (database export and drill), A3 (A/B policy), A4 (destination, if B), A5.1–A5.3.

## Do not repeat

- The Phase A audit; re-run `dlr.py compose summary` read-only to refresh it.
- The lab iterations: the workflow re-runs on PR and weekly.

## Not authorized by this mission's completion

Merge of #625/#619/#604/#612, deploy, migrations, Lovable changes, Railway production changes, P3.
