# Production parser — Backup & Recovery runbook

This runbook is for an operator who did not build the system. It covers backing up the worker, restoring it and validating the restore, then recovering production. All commands run from a checkout of `GameProAcademy/cs2-pro-hub`.

**Hard rules, at every step:**
- Never paste a secret into a terminal log, document, chat or ticket.
- Never set `DEMO_PIPELINE_BRIDGE_URL` or `DEMO_PIPELINE_BRIDGE_SECRET` on a test worker: that attaches it to the real queue. `br.py` refuses to run if they are set.
- Never restore over production "to test" (the DR runbook rule).
- Production changes (deploy, rollback, variables, scaling) are made **only by the owner** in the Railway panel, after a restore has been validated in isolation.

## 0. Prerequisites

| Need | How to check |
| --- | --- |
| Git, Python 3.12 (`python3.12`) | `git --version`, `python3.12 --version` |
| Network access to PyPI (only for creating a backup) | `python3.12 -m pip download --no-deps idna==3.20 -d /tmp/x` |
| Docker with access to Docker Hub (only for the reproduced image) | `docker pull python:3.12-slim@sha256:191083cdf6c7bda8c76158983163ead5d5cf7b77cf3033e805bb0f5296f51b4b` |
| About 1 GB free disk | `df -h` |
| For production recovery: an owner account on Railway (project "CS2 Pro Parser Worker") and on Lovable Cloud | — |

## 1. Create a backup of the deployed worker

1. Find the deployed commit, read-only: in Railway open `cs2-demo-parser` → Deployments → the active one; the commit is shown there. If `tools/backup-recovery/inputs/production-runtime.json` names another commit, update that file from the new build log first: `commit`, `packages`, `wheelFiles`, `baseImage`, `productionImage`.
2. Run:
   ```bash
   B=/secure/backups/br1-$(date -u +%Y%m%d)-<sha12>       # must not exist
   T=tools/backup-recovery/br.py; R=tools/backup-recovery/inputs
   python3 $T code-backup --commit <full-sha> --out "$B"
   python3 $T deps-lock --runtime $R/production-runtime.json --out "$B" --python python3.12
   python3 $T config-snapshot --config $R/railway-config.json --out "$B"
   python3 $T manifest --out "$B" --runtime $R/production-runtime.json --backup-id "$(basename "$B")"
   python3 $T verify --backup "$B"
   ```
3. Expect five lines with `"ok": true`. Anything else means **no backup**: fix the cause and use a new directory, because the tool never overwrites.
4. Copy `$B` to the owner's encrypted storage. Re-run `verify` on the copy.

**Alternative:** GitHub → Actions → "Backup & Recovery Drill (production parser)" → Run workflow, with `keep_full_backup` checked. Then download the `backup-recovery-full` artifact.

## 2. Restore and validate in isolation (drill; safe to repeat)

```bash
tools/backup-recovery/ci-restore.sh /tmp/br-drill [/path/to/authorized-lab-demo.dem]
```

The script does backup → verify → `restore-code` → `restore-env` → `restore-validate`, then the reproduced image, if Docker is available. To restore from an existing backup instead:

```bash
python3 $T verify --backup "$B"
python3 $T restore-code --backup "$B" --target /tmp/restore/repo
python3 $T restore-env  --backup "$B" --target /tmp/restore/venv --python python3.12
python3 $T restore-validate --backup "$B" --code /tmp/restore/repo --venv /tmp/restore/venv \
        [--demo /path/lab.dem] --report /tmp/restore/report.json
```

**Pass criteria:**
- `restore-validate` prints `"result": "PASS"`;
- the report shows `/version` with `build.commit` = backup commit and `declared_revision_matches: true`;
- preflight without a token returns 401, and with the test token returns 200;
- if a demo was given, `parse` has `events > 0`.

**Optional:** run the worker suite on the restored environment.

```bash
cd /tmp/restore/repo/services/cs2-demo-parser
/tmp/restore/venv/bin/python -m pip install pytest==8.3.4 pytest-asyncio==0.25.3
/tmp/restore/venv/bin/python -m pytest -q -p no:cacheprovider     # expected: all pass
```

## 3. Recover production (owner only; planned, not executed in B&R 1.0)

Pick the **smallest** action that fixes the incident. Validate each step before the next.

### 3a. Bad deploy: roll back on Railway

1. Railway → `cs2-demo-parser` → Deployments → the last good deployment (for example `c372485e`, commit `4f7466ec`) → **Rollback**.
2. Wait for "Healthcheck succeeded".
3. Validate (§4).

Railway keeps earlier deployments ("can roll back"). This uses Railway's own copy of the image.

### 3b. Railway's image is unavailable: rebuild from the source commit

1. Railway → service → Settings → Source: the same repository, branch `main` and root directory.
2. Deploy the known-good commit with "Redeploy" on its deployment.
3. Because the build re-resolves dependencies, check the build log afterwards. The installed versions must equal the lock; compare the `Successfully installed …` line with `locks/worker-<sha12>.requirements.lock.txt`. A mismatch means a dependency drifted: stop and decide whether to use 3c.

### 3c. Rebuild with the locked dependencies

This requires a reviewed PR, because it changes production build files. The owner merges a change so that the production Dockerfile installs from the lock (`--require-hashes`), with the base pinned by digest, as `tools/backup-recovery/docker/Dockerfile.restore` does. Then deploy as in 3b. **Not done in B&R 1.0.**

### 3d. Service or project lost: recreate

1. Railway: create a service from GitHub `GameProAcademy/cs2-pro-hub`, branch `main`, root `services/cs2-demo-parser`, builder Dockerfile.
2. Apply the settings in `tools/backup-recovery/inputs/railway-config.json`:
   - health check `/health`, 30 s;
   - restart policy `ALWAYS`;
   - region `sfo`, 1 replica;
   - CPU 8, memory 8 GB;
   - watch pattern;
   - IPv6 egress off.
3. Set variables, following `SECRETS_RECOVERY_PROCEDURE.md`. Set the non-secret values from the owner's encrypted copy. `PARSER_REVISION` and `PARSER_BUILD_REVISION` must both be `git:<deployed full sha>`.
4. **First deploy without** `DEMO_PIPELINE_BRIDGE_URL` and `DEMO_PIPELINE_BRIDGE_SECRET`, so the worker cannot consume the queue. Validate (§4).
5. Domain: add `parser.gamepro.network` to the new service, then update the CNAME at Hostinger (DNS). The app-side URL stays the same.
6. Add the bridge variables last, in one window, with the same values as the app side. Watch §4.

### 3e. Database, storage or queue incident

Follow `docs/security/CS2_PRO_DISASTER_RECOVERY_RUNBOOK.md` (scenarios 1–3 and 11–12) and `docs/QUEUE_RECOVERY_PROTOCOL.md`. After a database restore, apply the job sequence in `BACKUP_RECOVERY_STRATEGY.md` §C7. **Never replay the queue blindly.**

## 4. Validate production after any recovery (read-only)

1. Railway deploy logs show `Healthcheck succeeded`, then `build_identity embedded=True commit=<sha> declared_revision_matches=True`.
2. `GET https://parser.gamepro.network/version` → `build.commit` = the expected commit, `parser.version` = `0.42.2`.
3. The DR runbook "VALIDATE" list: upload **one** small known demo and see it processed end to end.
4. Watch `worker.auth_failed` and errors in the Railway logs for 30 minutes.

## 5. Rollback of a recovery

- If 3b, 3c or 3d leaves things worse, roll back to the previous deployment (3a).
- If a new service was created, point the CNAME back to the old one.
- If the bridge was enabled on a wrong service, remove the two bridge variables immediately. The queue keeps the jobs, and the lease and heartbeat protocol returns in-flight dispatches.

## 6. Timing reference (measured in this mission)

| Step | Measured |
| --- | --- |
| Backup (code, dependencies, config, manifest, verify) | 9.0 s (laboratory host); CI in `RESTORE_VALIDATION_REPORT.md` |
| Restore code | 1.4 s |
| Restore environment (30 wheels, hashes enforced) | 7.3–7.8 s |
| Restored worker start to healthy | 0.5–1.0 s |
| Parse of the 112 MB lab demo on the restored worker | 55.5–60.7 s |
| Full drill without image (`ci-restore.sh`) | 79 s |

Railway build and deploy times are not measured here: that would need a deploy. The 2026-11-25 build log shows about 45 s from build start to health check.
