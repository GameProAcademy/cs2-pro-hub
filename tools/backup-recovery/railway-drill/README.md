# A5: Railway isolated recovery drill (kit)

These are the exact `Dockerfile` and `selfcheck.py` used in the owner-authorized A5 drill on 2026-12-12. The run is recorded in `docs/backup-recovery/RESTORE_VALIDATION_REPORT.md` §7.

They are kept here so the drill can be repeated. They are **not** used by any production build.

## How the drill source was assembled

The drill used a temporary branch. It was deleted after the drill.

1. Verify the backup and restore the code from its bundle:
   ```
   python3 tools/backup-recovery/br.py verify --backup <backup>
   python3 tools/backup-recovery/br.py restore-code --backup <backup> --target <dir>
   ```
   `<dir>` is now at commit `4f7466ec`.
2. In `<dir>`, add `tools/backup-recovery/railway-drill/` with these files:
   - `Dockerfile` and `selfcheck.py` (this folder)
   - from the backup: `code/code-manifest.json`, `dependencies/requirements.lock.txt`, `backup-manifest.json`
3. Commit on a branch named `drill/<name>`. Push it.

## Railway service settings

Create a new service in a **separate, private project**:
- Source: repo pinned to that commit
- Dockerfile path: `tools/backup-recovery/railway-drill/Dockerfile`
- Healthcheck: `/health`, timeout 120 s
- Restart: `ON_FAILURE`, 1 retry
- Resources: 2 vCPU / 2 GB

Do **not** create:
- variables
- a domain
- a volume

`selfcheck.py` generates the test token inside the container. It refuses to start if a bridge, token or database variable is present.

## Reading the result

Read the deploy log line `BR_A5_RESULT {...}`.

## Cleanup

1. Delete the service.
2. Delete the branch.
3. Run a read-only audit (see §7 of the report).
