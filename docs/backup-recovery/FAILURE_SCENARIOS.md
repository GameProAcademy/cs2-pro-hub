# Production parser — failure scenarios

Each row lists how a failure is detected, the first safe action, how to recover, and how recovery is validated. Runbook sections are in `BACKUP_RECOVERY_RUNBOOK.md`.

**Owner** = action in a provider panel (Railway, Lovable, Hostinger), done only by the owner.

| # | Scenario | Detection | First safe action | Recovery | Validation | Tested in B&R 1.0? |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Bad deploy (new commit breaks parsing) | Errors after a release; `/version` shows the new commit; failing jobs | Stop further releases | Owner: Railway rollback to the last good deployment (runbook §3a) | Runbook §4 | No (forbidden on production). The procedure is documented. |
| 2 | Corrupted or drifted dependencies (a rebuild pulls new transitive versions) | Build log versions differ from `locks/worker-<sha>.requirements.lock.txt` | Do not promote the build | Roll back (§3a). Long term: adopt the lock in production (§3c, owner PR). | Compare the `pip list` of the image with the lock | **Yes:** drift reproduced (pandas, uvloop, idna differ today); hashed restore matches production |
| 3 | Lost configuration | A setting or variable missing from Railway | — | Owner: re-apply from `inputs/railway-config.json` and the owner value backup | Health check, `/version` | Snapshot verified; re-apply not exercised |
| 4 | Wrong variable value | `WorkerConfigurationError` at start (fail-closed), `declared_revision_matches=false`, `worker.auth_failed` | Revert the variable | Owner: correct from the owner backup | `/version` | Fail-closed checked: production mode requires `git:<sha>` |
| 5 | Worker crash or hung | Health check fails; jobs stay `processing` | Railway restarts it (`ALWAYS`) | The queue lease returns dispatches (`QUEUE_RECOVERY_PROTOCOL.md`) | Jobs progress | Provider behaviour; not exercised |
| 6 | Railway unavailable | Jobs stay queued; `/health` fails | None: the queue holds the jobs | Owner: wait; or recreate the service elsewhere from the backup (§3d), then move the DNS CNAME | Runbook §4 | **Restore of the worker outside Railway is tested** (local venv plus reproduced image in CI) |
| 7 | Queue problems (stuck, duplicate, lost acknowledgement) | Ledger and job state mismatch | Do not replay the queue | Recovery protocol: execution id per dispatch, reconciliation | Probes in `scripts/queue/` | Protocol documented; not exercised here |
| 8 | Lost or corrupted backup artifacts | `br.py verify` fails (size, sha256, missing, unlisted) | Do not restore from it | Use another copy (CI artifact, owner copy) or create a new backup | `verify` | **Yes:** unit tests for corruption, truncation, missing and unlisted files |
| 9 | Incompatible parser change (demoparser2 or contract) | Contract mismatch, CI parser tests | Do not deploy | Keep the pinned 0.42.2 lock; roll back | Worker suite on the restored environment | Worker suite passes on the restored 0.42.2 environment |
| 10 | Operator error (deleted service, wrong branch) | Deploy history | Stop | §3d | §4 | Documented |
| 11 | Infrastructure loss (account or project) | — | — | Code from GitHub or the owner bundle; dependencies from the wheelhouse; configuration from the snapshot; secrets rotated (secrets procedure, case 3) | §4 | Worker part tested; account recovery not testable |
| 12 | Database loss or corruption | App errors, wrong data | Stop writes (DR runbook) | Owner: provider restore; then job reconciliation (strategy §C7) | DR runbook VALIDATE | **Not tested:** blocked, no isolated copy |
| 13 | Demo files lost | `DEMO_NOT_FOUND` | — | Re-upload by the player | SHA-256 match | **No backup** (owner decision, strategy §C6) |
| 14 | Restored worker accidentally attached to the production queue | — | Prevented: `br.py` refuses if bridge variables are set; drills never set them | Remove the bridge variables immediately | — | **Yes:** unit test for the refusal |
| 15 | Interrupted restore | Tool exits non-zero | — | Re-run into a new directory; a partial directory is removed automatically | Completion marker for the environment; atomic rename for the code | **Yes:** unit test |
