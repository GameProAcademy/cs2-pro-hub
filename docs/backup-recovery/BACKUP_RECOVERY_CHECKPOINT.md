# Backup & Recovery 1.0 — checkpoint

> Resume here. The real GitHub and Railway state always wins over this file. Verify it before continuing.

| Item | Value |
| --- | --- |
| Mission | CS2 PRO — PRODUCTION PARSER BACKUP & RECOVERY 1.0 |
| Branch / PR | `feat/production-parser-backup-recovery-1-0` / [#619](https://github.com/GameProAcademy/cs2-pro-hub/pull/619), **draft**, base `main` `9c8d3c03` |
| Production worker | Railway `cs2-demo-parser`, deployment `c372485e`, commit `4f7466ec448ed5736ca337224890cd56aae10b85` (worker files identical to `main`), image `sha256:10ece680…` |
| Backup | `br1-20261211-4f7466ec`. Manifest at `docs/backup-recovery/backup-manifest.json`; lock at `tools/backup-recovery/locks/worker-4f7466ec.requirements.lock.txt` |
| Overall status | **PARTIAL.** The worker is backed up and restorable (proven in LAB, in CI and on Railway by A5). The data layer (database, storage, queue) is not verifiable or not protected without owner action. |

## Classification

| Component | Status | Reason |
| --- | --- | --- |
| K1 Code | **PASS** | Commit preserved; SHA and 76 file hashes recorded; restore proven (LAB ×4, CI) |
| K2 Dependencies | **PASS WITH DOCUMENTED LIMITATIONS** | 30 exact versions with hashes; reproducible lock (LAB ×2 and CI identical); restore proven; 603 worker tests pass. Byte equality with the wheels inside the Railway image not proven. |
| K3 Image | **PASS WITH DOCUMENTED LIMITATIONS** | Production digest recorded. Reproduced image built from the backup and started in CI, and **rebuilt and run on Railway** (A5: image `sha256:1d0957e5…`, health, version and preflight PASS). The production image itself is held only by Railway; rollback of the production service not exercised (forbidden). A durable image copy (tarball or GHCR) is pending an owner decision. |
| K4 Configuration | **PASS WITH DOCUMENTED LIMITATIONS** | All settings and 15 variable names documented. Secret inventory and recovery procedure written. **Values not captured** (owner action A1). |
| K5 Database | **BLOCKED** | Mechanism only documented (daily backup ≤ 14 days, monthly export); not verifiable with the available tools; no isolated restore possible without exporting production data |
| K6 Storage | **BLOCKED** | No independent copy exists; no access; policy decision pending (A3, A4) |
| K7 Jobs and queues | **PARTIAL** | Reconciliation strategy documented with idempotency (execution id per dispatch, at most one committed result); no queue touched; not exercised |
| K8 End-to-end restore (worker) | **PASS** | Worker restored; health OK; build revision checked; production parse entrypoint working on the lab demo (3199 events); times recorded. **Railway recreation proven by A5**: separate service built from the backup, healthy in 1.54 s, about 55 s from deployment to healthcheck OK; see `RESTORE_VALIDATION_REPORT.md` §7. |
| K9 Security | **PASS** | No secret exposed; no production, Lovable or database change; restored workers cannot reach the queue |

## Owner actions (each specific)

| # | Action | Where | Who / permission | Risk | How to verify |
| --- | --- | --- | --- | --- | --- |
| A1 | Save all 15 Railway variable name=value pairs to the password manager or an encrypted file | Railway → cs2-demo-parser → Variables (raw editor) | Owner, Railway project admin | Exposure if done on an untrusted device | Count 15 entries; names match `inputs/railway-config.json` |
| A2 | Confirm database backups (enabled, retention, last backup time) and run one monthly export, then the yearly local `pg_restore` drill on a disposable database | Lovable → Cloud → Database (backups / export); local PostgreSQL 16 | Owner | The export holds personal data (password hashes): keep it encrypted and delete local copies after the drill | Table count about 141 public tables; row counts of `matches`, `demo_jobs`; latest migration = the repository's latest |
| A3 | Decide the demo retention policy (§C6: Option A, accept re-upload; or Option B, encrypted copy of selected demos) | — | Owner | B has a storage cost; A loses unrecoverable demos | Decision recorded in this checkpoint |
| A4 | If B: choose an encrypted destination and approve its cost | — | Owner | Cost, privacy | A restore of one object with SHA-256 equal to `demo_sha256` |
| A5 | **DONE, 2026-12-12.** Railway isolated recovery drill: PASS. Service `c5cdd332` deleted; branch `drill/a5-railway-recovery-4f7466ec` deleted; read-only audit clean; production unchanged; observed extra cost US$0. | Railway | Owner authorized (2026-12-11, 21:17 and 21:32 BRT) | — | `RESTORE_VALIDATION_REPORT.md` §7.6 |
| A5.1 | Decide whether to delete the **empty** project `br-a5-recovery-drill-temp` (`dffd5add-1d77-45be-a99f-7e0ff3a51269`): 0 services, 0 volumes, 0 buckets, no variables. Keeping it allows A5 to be repeated quickly. | Railway → project → Settings → Danger | Owner (no deletion tool available to Claude) | None (empty) | `list-projects` shows only `CS2 Pro Parser Worker` |
| A6 | Optional: allow a read-only pull of the production image to compare wheel bytes | Railway registry | Owner | Low | `pip list` and file hashes equal to the lock |
| A7 | Decide: keep the reproduced image (CI tarball, 90 days) and/or push it to GHCR | GitHub | Owner | GHCR package visibility must be private | Image digest recorded per release |
| A8 | Decide: adopt the hashed lock and the pinned base in the production Dockerfile (separate reviewed PR) | GitHub, then a Railway deploy | Owner | It is a production build change | Build log versions equal the lock |
| A9 | Optional: tag each production deploy (`parser-prod-<date>-<sha12>`) | GitHub | Owner or an authorized push | None | `git tag --contains 4f7466ec` |
| A10 | Update the outdated note in `docs/QUEUE_RECOVERY_PROTOCOL.md` ("deployed worker `91aeee8`"), after checking whether `4f7466ec` contains that protocol code | Repository | Any reviewer | None | — |

## Readiness for P3

The official worker can be rebuilt and validated from the backup, without improvisation. P3 (experimental, browser-only) does not touch the worker. From the worker-protection standpoint nothing blocks the owner's decision on P3. The data-layer actions A1–A4 are independent of P3 but remain open.

**P3 is not started.**

## Do not repeat

- The Phase A audit.
- The backup `br1-20261211-4f7466ec` (deterministic; re-run the drill instead).
- The laboratory restores.
- A5 (Railway drill). To repeat it, use `tools/backup-recovery/railway-drill/README.md`, and only with a new owner authorization.

To re-check, use: GitHub Actions → "Backup & Recovery Drill (production parser)".
