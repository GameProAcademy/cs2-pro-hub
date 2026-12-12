# Database restore runbook

Two different operations. Do not confuse them.

| | What | Where | Effect |
| --- | --- | --- | --- |
| **Drill (this page)** | Restore an export into a **disposable** database and validate it | owner's machine or an isolated lab | none on production |
| Production rollback | Lovable **Restore** of a daily backup | Lovable panel | **Replaces production**: data after that point is lost, cannot be undone. Owner decision only, see `INTEGRATED_DISASTER_RECOVERY.md` §3. |

## 1. Target

Use PostgreSQL **17** (production is 17.6) with Supabase's roles and extensions.

**Recommended target.** The Supabase CLI local stack, with Docker on the owner's machine.
1. Run `supabase start` in an empty directory.
2. Create an **empty database** there: `CREATE DATABASE recovery;`.

**Why not the stack's `postgres` database.** pg_cron can only exist in `postgres`, so restoring into a different database makes the scheduled jobs impossible by construction.

**Credentials.** Use the stack's own local credentials. **Never** production credentials.

## 2. Restore

```bash
python3 tools/data-layer-recovery/dlr.py verify-archive --archive export.dump --manifest prod-YYYYMMDD.manifest.json
python3 tools/data-layer-recovery/dlr.py restore --archive export.dump --manifest prod-YYYYMMDD.manifest.json \
  --target-dsn "postgresql://postgres@127.0.0.1:54322/recovery" --workdir restore-YYYYMMDD \
  --allow-error 'pg_cron|cron\.|schema "cron"|extension "pg_cron"' --allow-error 'already exists'
```

The tool refuses to restore when any of these holds:
- the archive size, SHA-256 or table of contents differs from the manifest;
- the target is not local;
- the target already has tables in `public`, `pgmq` or `private`;
- the work directory is not empty.

## 3. What is never restored, and why

**Excluded:**
- `cron.job`
- `cron.job_run_details`
- `net.http_request_queue`
- `net._http_response`

**Why.** Production has 11 active pg_cron jobs. `cs2-demo-pipeline` runs every minute and authenticates with a secret held in `private.pipeline_scheduler_secret`. A copy that ran those jobs would call production endpoints with production credentials.

**Production recovery.** When this is a real recovery into a new production project, the jobs are re-created deliberately, after the endpoints and secrets of the new project are set. They are never replayed from a dump.

## 4. Post-restore steps (in this order)

1. **Database settings.** Reapply what `pg_dump` does not carry:
   - `ALTER DATABASE recovery SET app.settings.jwt_exp = …` and `… SET idle_in_transaction_session_timeout = …`. Values are in the production panel; they were not read by this audit.
   - For a real recovery only: `ALTER ROLE authenticator SET pgrst.db_pre_request = 'public.pgrst_check_request';` (migration `20261210120000`). **Security-relevant.**
2. **PGMQ.**

   ```bash
   dlr.py pgmq-repair --dsn … --queue demo_parse --min-next-id <pgmqSequences.q_demo_parse_msg_id_seq from the inventory> --apply
   ```

   This re-registers the queue in `pgmq.meta`, keeps or restores the `msg_id` identity and restarts the sequence above every id ever used. Without it, new message ids restart at 1 and collide with archived ids. Production has archived ids up to 143.
3. **Validate structure and rows:**

   ```bash
   dlr.py inventory --dsn … --label restored --out restored.json --rowcounts
   dlr.py compare --source prod-YYYYMMDD.inventory.json --target restored.json --rowcounts --out compare.json
   ```

   **Pass** means:
   - `result` is PASS;
   - no strict difference;
   - row counts equal for every table in `public`, `pgmq` and `private`.

   `platformDifferences` (storage-api objects) are listed but are not a failure.
4. **Reconcile jobs and queue:** `dlr.py reconcile --dsn … --out reconcile.json`, see `DEMO_JOBS_RECONCILIATION.md`.
5. **Record** the timings from `restore-report.json`, `compare.json` and `reconcile.json` in `RPO_RTO_MEASUREMENTS.md`.

A `pg_restore` without errors is **not** a pass. Only steps 3 and 4 decide.

## 5. Proven in the laboratory

The CI lab (`.github/workflows/data-layer-recovery-lab.yml`) runs this exact sequence. The source is built from the migrations, with production's PGMQ layout and synthetic in-flight jobs. The restore goes into a `--network none` container. Results are in `RESTORE_VALIDATION_REPORT.md`.

**Not yet proven:** the same sequence on a real Lovable export (A2).
