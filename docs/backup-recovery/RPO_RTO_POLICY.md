# Production parser — RPO, RTO and retention policy (Phase F)

Three kinds of figures are kept apart:
- **Tested**: measured in this mission.
- **Provider**: what Railway, Lovable or GitHub state or show.
- **Proposed**: a target, not yet tested.

Nothing here is a guarantee. The current infrastructure gives none.

## Matrix

| Component | Proposed RPO | Proposed RTO | Evidence | Limitation |
| --- | --- | --- | --- | --- |
| Code | 0. Every deploy is a Git commit; the bundle holds full history. | 5 min to restore and verify the source | **Tested:** code restore in 1.4 s, all 76 file hashes equal, local and CI | GitHub is the primary copy; no tag yet marks deploys |
| Dependencies | 0 per release, if the lock is refreshed at each release | 10 min | **Tested:** hashed install of 30 wheels in 7.3–7.8 s; versions equal production; worker suite 603 pass | Needs PyPI or the saved wheelhouse. The bytes of the image's wheels are not proven equal (no registry access). |
| Worker image | Last approved release | Railway rollback: about 1–2 min (**provider**; not exercised). Reproduced image: build plus start, see CI. | **Tested in CI:** reproduced image from the backup, health, `/version`, preflight. **Not tested:** Railway rollback. | Reproduced image is equivalent, not byte-identical. The base image comes from Docker Hub by digest and is not copied. |
| Configuration | Last authorized change, if the snapshot is refreshed then | 30 min to recreate the service by hand from the snapshot | **Documented:** snapshot of every setting and variable name | Values (incl. non-secret ones) are only in the owner backup (pending) |
| Secrets | Last owner backup | 30 min, plus owner availability; the pair must be rotated together | **Procedure only** | Depends on the owner. Not testable without production secrets. |
| PostgreSQL | **Provider:** daily backup, ≤ 24 h (DR runbook, to verify); monthly export ≤ 1 month | Hours, depends on the provider or support | **Documented only.** Not verifiable with the available tools. | No PITR is known. No restore drill on record. |
| Storage (demos) | None. A lost object is lost. | Re-upload by the player | **No backup** | Gap. Options in `BACKUP_RECOVERY_STRATEGY.md` §C6. |
| Jobs and queue | Same as PostgreSQL | Same as PostgreSQL, plus reconciliation per §C7 | **Protocol documented** (at-least-once delivery, one committed result) | Reconciliation after a restore is not exercised |

## Measured times (this mission)

| Operation | Time | Where |
| --- | --- | --- |
| Create a backup (code, wheels, config, manifest, verify) | 9.0 s | laboratory host, PyPI reachable |
| Restore code and verify | 1.4 s | laboratory host |
| Restore environment, hashes enforced | 7.3–7.8 s | laboratory host |
| Restored worker start to healthy | 0.5–1.0 s | laboratory host |
| Parse of the 112 MB lab demo | 55.5–60.7 s | laboratory host, 2 vCPU |
| Full drill without image | 79 s | laboratory host |
| Full drill with reproduced image | see `RESTORE_VALIDATION_REPORT.md` | GitHub Actions |
| Railway build to health check (production, 2026-11-25) | ~45 s | **provider** build log |

## Retention (proposed; costs R$0 unless the owner chooses otherwise)

| What | Keep | Where | Cost |
| --- | --- | --- | --- |
| Code | Forever | GitHub, plus an owner bundle copy at each release | 0 |
| Lock and manifest per release | Forever (small, versioned) | Repository | 0 |
| Wheelhouse and reproduced image | Last 3 releases | Owner encrypted storage; or CI artifacts on demand (90 days) | 0 for CI on a public repository. Owner storage about 0.2 GB per release. |
| Configuration snapshot | Every change | Repository (names) plus the owner encrypted copy (values) | 0 |
| Database exports | 3 monthly | Owner encrypted storage (DR runbook) | 0 |
| Demo copies | Owner decision (§C6) | — | Grows by about 0.1–0.5 GB per demo |

## Frequency (proposed, justified)

| Action | When | Why |
| --- | --- | --- |
| Code, lock, manifest | At each worker release | The worker changes only on purpose (the watch pattern blocks automatic builds) |
| CI drill | Every PR touching the worker or tools, plus weekly | Detects drift: PyPI, base image, tool rot |
| Image | At each approved release | Gives a rollback point outside Railway |
| Configuration snapshot | After each authorized Railway change | Railway changes are rare and manual |
| Database export | Monthly | DR runbook; free |
| Restore drill on a disposable database | Yearly (DR runbook), plus after any provider change | Proves the export is usable |
