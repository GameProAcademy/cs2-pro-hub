# Security and privacy audit: Data Layer Backup & Recovery 1.0

## 1. Every action on a live system

### Lovable Cloud (project `91478977-…`)

**Access path.** The read-only query tool. The session was role `postgres`, and it reported `transaction_read_only = off`, so the tool *can* write. No write was issued.

| # | What | Kind |
| --- | --- | --- |
| 1 | Database status | metadata |
| 2–4 | Server version, extensions, size, per-schema object counts | catalog `SELECT` |
| 5 | Migration versions (list of version numbers), pg_cron job names, schedules and `active` | `SELECT`. Commands not read; only their md5 later. |
| 6 | Existence of objects from unrecorded migrations; md5 of one function source | catalog `SELECT` |
| 7 | Columns of `demo_jobs`, `uploads`, `demo_job_dispatch_closures`; bucket settings; pgmq queue list | catalog `SELECT` |
| 8 | Aggregates: objects per bucket, jobs and uploads per status, queue metrics (`pgmq.metrics` is read-only), archive count, closures per reason | aggregate `SELECT` |
| 9 | Aggregates: storage/database integrity counts | aggregate `SELECT` |
| 10–17 | Structural fingerprints: whole-schema digests; bucketed digests; per-function 8-hex hashes (public functions); 6 sample definitions' hashes and 3 tables' ACL strings; constraint hashes of one bucket | catalog `SELECT` |
| 18 | Row counts of 148 tables | aggregate `count(*)` |
| 19 | Retention aggregates; `evaluate_demo_deletion_gate(id)` per stored demo, aggregated by reason | `SELECT` plus a **STABLE** function. Its production body was read immediately after the first call and contains no write. Volatility `s` forbids writes anyway. |
| 20 | Extension membership, owners and ACLs of the pgmq objects and `private.pipeline_scheduler_secret` | catalog `SELECT` (the secret's **value was not read**) |
| 21 | Session `search_path`; **keys only** of database and role settings | catalog `SELECT` |

**A2 phase (2026-12-12, later session):**

| # | What | Kind |
| --- | --- | --- |
| 22 | Test of the guard: `BEGIN TRANSACTION READ ONLY; SELECT current_setting('transaction_read_only') …; COMMIT;` | it returned `on`. From then on every query ran inside a READ ONLY transaction. |
| 23–25 | M1: `md5(prosrc)`, whitespace/comment-insensitive md5s and attributes (volatility, `SECURITY DEFINER`, `search_path`) of the 36 divergent functions | catalog `SELECT`, READ ONLY. No function text was read. |
| 26 | Autopilot mission (2026-12-12): one summary query (database size, migration count, objects, cron job count, buckets and object totals, jobs by status, queue counts, auth user bucket and providers, MFA count, auth/storage schema versions) | catalog and aggregate `SELECT` inside `BEGIN TRANSACTION READ ONLY`. No user row, e-mail or secret value was read. |

**Not done:** no `INSERT`, `UPDATE`, `DELETE`, DDL, `pgmq.send/read/pop/archive`, export, backup, restore or Storage access. No message was sent to the Lovable agent.

### Railway

None in this mission. The empty project `br-a5-recovery-drill-temp` is untouched.

### GitHub

| Item | Detail |
| --- | --- |
| Branch | `feat/data-layer-backup-recovery-1-0`, from `main` `df3960fa` |
| PR | Draft #625 |
| CI | Workflow runs on this branch only |
| Not touched | `main`, #604, #612, #619 |

## 2. Checks

| Check | Result |
| --- | --- |
| Personal data in the repository or artifacts | None. Production numbers are aggregates. No user ids, e-mails or paths. Per-table counts of account tables are not published. |
| Dumps in Git or artifacts | None. The lab archive is synthetic and is **not** uploaded; the artifact holds JSON reports only. `seed.json` is removed before upload. |
| Secrets in Git | None. Secret-pattern scan (JWT, `sk_`/`pk_`, `ghp_`, private keys, DSN with password) clean. |
| Secret-like value in a CI **log** | **One occurrence, now fixed.** Run 48918345684 printed the local Supabase stack's built-in development JWT secret (the public default value of `supabase start`, not a credential of any real system) while listing database settings. The lab now records setting **keys** only (commit `a325846f`). The log remains in the public run history. It protects nothing. |
| Production credentials in the lab | None. Lab target `--network none`; restores go into databases where pg_cron cannot exist. |
| Workflow permissions | `contents: read`, no `secrets.*` referenced, pinned action SHAs |
| Tool safety | Non-local hosts refused; no overwrite; archives verified before restore; credential-like content refused in outputs; restore never loads `cron.job` or `pg_net` queues |

## 3. Risk matrix (residual)

| Risk | Likelihood | Impact | Mitigation / owner action |
| --- | --- | --- | --- |
| No independent database copy exists today | present | high | A2: monthly export + drill |
| A restored copy runs production cron jobs | low (tool excludes them) | high | `DATABASE_RESTORE_RUNBOOK.md` §3; manual restores must follow it |
| Restore silently disables the session check (`pgrst.db_pre_request` is a role setting, not in the archive) | high if forgotten | high (security) | Post-restore step 4.1; part of the drill |
| PGMQ sequence restarts and ids collide with the archive | high on a plain restore | medium (queue errors) | `pgmq-repair` |
| Export file leaks (personal data, password hashes) | medium | high | Client-side encryption, two owner-held copies, delete the export from Lovable Storage, never share |
| Demo files lost with Storage | low | medium (results stay in the database) | A3 decision |
| Backup copies outlive the retention promise | medium with Option B | legal/privacy | Deletion propagation (`STORAGE_BACKUP_RUNBOOK.md` §4) |
| The read-only query tool can write | present | high if misused | **Mitigated without touching production:** `dlr.py compose` wraps every query in `BEGIN TRANSACTION … READ ONLY … COMMIT`, so PostgreSQL itself rejects writes. Verified in that tool, and unit-tested (a guarded INSERT fails). A dedicated read-only role (`supabase_read_only_user` exists) remains the better long-term tool; that is an owner decision. |
| A restored copy holds the production scheduler secret and personal data | certain during A2 | high | It stays on the owner's machine, in a `--network none` container. `post-restore-check` reports presence only. The database is dropped after the drill. |
| Restore errors could echo row values | possible | medium | Errors are redacted (key values, `DETAIL`/`CONTEXT` lines, e-mails, long literals) before any report |
| Vault secrets not portable | certain | medium | Owner re-creates secrets after a project move (A1 + Lovable secrets) |

## Autopilot mission addendum (2026-12-12)

- `a2/autopilot.py` never reads, stores or prints production credentials. If `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL`, `SUPABASE_DB_URL`, `DEMO_PIPELINE_BRIDGE_*`, `PARSER_TOKEN` or `LOVABLE_CRON_SECRET` is set, `doctor` blocks and `restore` refuses. Only the variable **names** are reported (unit test `test_production_env_is_a_blocker`).
- The age private key path is passed per command (`--identity`) and is never written to `config.json`, `state.json` or a report. Decrypt tests write a temporary plaintext under `~/cs2pro-a2/tmp/`, which is deleted in a `finally` block (unit test `test_age_round_trip_on_distinct_devices`).
- The Auth/Storage audit stores counts, provider names, bucket ids and a digest of policy text only. No e-mail, user id, hash, token or object path is stored.
- Attempting to install PostgreSQL tooling on the owner's machine (downloading micromamba from GitHub releases) was **blocked by auto mode** and was not retried by any other route.
- Physical-device check (2026-12-12): copy independence is approved only with distinct, valid disk serial numbers returned by a read-only Windows CIM query, or by the owner's disconnect proof. Paths, drive letters, mount points and `st_dev` are never evidence. Full serial numbers are kept only in memory; reports carry a 12-character SHA-256 digest. The PowerShell query contains no `Set-`, `Remove-`, `New-`, `Format-`, `Mount-` or `Dismount-` cmdlet (unit test `test_query_is_read_only`). The disconnect proof only reads files and compares hashes; it never ejects, moves or deletes anything.
