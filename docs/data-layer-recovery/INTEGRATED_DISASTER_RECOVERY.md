# Integrated disaster recovery: order of operations

## 1. Decide which disaster

| Situation | Path |
| --- | --- |
| Bad data or a bad migration, project intact | **L1 platform restore** (§3), owner decision; or targeted repair from a drill copy |
| Lovable project or database lost | **L2 export** into a new Supabase/Lovable project (§2) |
| Storage lost, database intact | `STORAGE_RESTORE_RUNBOOK.md` C |
| Worker lost | `docs/backup-recovery/BACKUP_RECOVERY_RUNBOOK.md` (Backup & Recovery 1.0) |
| Queue stuck, data intact | `PGMQ_RECOVERY_RUNBOOK.md` §4 |

## 2. Full recovery order

This is the mission's E4 sequence.

1. **Stop new work.** Keep the Railway worker off the restored database until step 8 (no bridge variables pointing at it).
2. **Recover PostgreSQL.**
   - `verify-archive`;
   - `restore` into an empty database (pg_cron and pg_net queues excluded).
3. **Validate schema and migrations.**
   - Reapply database and role settings, including `authenticator`'s `pgrst.db_pre_request`.
   - `pgmq-repair`.
   - `inventory` then `compare` against the manifest's inventory: strict differences = 0, rows equal.
4. **Recover Storage, if a copy exists:**
   - recreate the buckets with the recorded settings;
   - upload the objects (Option B) or wait for re-uploads (A).
5. **Validate objects:** `storage-check` (SHA-256 against `demo_sha256`).
6. **Recover or rebuild jobs:** `reconcile`.
   - `recover_stale_demo_jobs` for dead leases.
   - Messages for missing or terminal jobs are left for the claim function to archive.
   - Pending jobs without a message are the documented gap.
7. **Rebuild the queue:** already done by step 3 (`pgmq-repair`) plus step 6.
8. **Activate workers.**
   - Point a worker at the recovered environment only.
   - Re-create the pg_cron jobs deliberately, with the new project's endpoints and secrets.
9. **Reconcile again** until the result is `CONSISTENT`.
10. **Validate integrity:**
    - `compare` (structure, rows);
    - `storage-check`;
    - spot-check one processed match in the UI.
11. **Declare recovery complete** only when steps 3, 5, 9 and 10 pass and their reports are kept.

## 3. Platform restore (L1)

L1 **replaces production**:
- data written after the chosen backup is lost;
- it cannot be undone;
- the schema is reverted too, so app code may not match.

**Before using it:**
1. Take an L2 export of the current state, so the lost window can be examined.
2. Record the restore point.

**After it:** run steps 3 (`compare` against a fresh read-only inventory), 6 and 9.

**Owner only.**

## 4. What was exercised

| Step | Lab (synthetic) | Production |
| --- | --- | --- |
| 2–3 | PASS ×2 | not tested (A2) |
| 4–5 | PASS (synthetic files) | not tested (no copy exists; A3/A4) |
| 6–7, 9 | PASS | not tested |
| 8 | production worker loop against the restored database through the recovery probe: 22/22 PASS | not tested |
| 10 | PASS | not tested |

**No step touched production.** The lab target had no network.
