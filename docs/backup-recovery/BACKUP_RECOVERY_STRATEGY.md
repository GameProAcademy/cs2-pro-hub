# Production parser — Backup & Recovery strategy (Phase C)

**Principle.** There are several independent copies, and a copy counts only after a restore from it has been executed and checked. Code backup, configuration backup and data backup are separate problems with separate owners.

## C1. Code

**What:**
- the exact deployed commit, `4f7466ec448ed5736ca337224890cd56aae10b85`;
- its full Git history (`git bundle`, 11.6 MB, `git bundle verify` passes);
- the SHA-256 of every file in `services/cs2-demo-parser`, 76 files (`code/code-manifest.json`).

**How:** `br.py code-backup`.
- The bundle is built from a temporary local ref, which is deleted right after; the source repository is not changed.
- There are no submodules.

**Copies:**

| Copy | State |
| --- | --- |
| GitHub | Exists today |
| CI artifact (`backup-recovery-full`, on request, 90 days) | Available |
| Owner's encrypted copy | Proposed; owner action |

**Restore:** `br.py restore-code`.
- Fetches from the bundle into a `.partial` directory.
- Checks out the commit and verifies `HEAD` and all 76 file hashes.
- Only then renames the directory into place.

**Proposed (owner).** Create a Git tag for each production deploy, for example `parser-prod-2026-11-25-4f7466ec`. Tags need a push to the shared repository, so this tool does not create them.

## C2. Dependencies

**Problem.** There is no lockfile and no hashes. Re-resolving `requirements.txt` today already gives different versions for three packages: pandas, uvloop and idna.

**How:** `br.py deps-lock`.
- Takes the 30 exact versions read from the production build log.
- Downloads exactly those wheels for CPython 3.12 / linux x86_64.
- Fails unless the file names equal the 30 names in that log.
- Writes `requirements.lock.txt` with one SHA-256 per wheel.

The committed copy is `tools/backup-recovery/locks/worker-4f7466ec.requirements.lock.txt`. Two independent runs gave byte-identical locks and wheels.

**What it represents:**
- The same package versions and the same wheel *files*. PyPI files are immutable by name.
- **Not proven:** that these bytes equal the bytes inside the Railway image. That would need registry access.

**Not changed.** The production `requirements.txt` and the production `Dockerfile` are untouched. Adopting the lock in production is a separate, reviewed change (owner decision).

## C3. Worker image

| Copy | State |
| --- | --- |
| Production image `sha256:10ece680…` | Exists only in Railway's registry. Railway offers rollback or redeploy of earlier deployments. |
| Reproduced image | Built by `docker/Dockerfile.restore` **from the backup only**: base pinned to the production digest; wheels from the wheelhouse with `--require-hashes`; the same 17 modules, `BUILD_INFO.json`, user 10001, port and `CMD`. CI checks the file set, non-root user, package versions, `/health`, `/version` (commit matches) and preflight. |
| Keeping the reproduced image | `docker save` tarball plus SHA-256 as a CI artifact on request (90 days). A registry push (GHCR) is not done: owner decision. |

The reproduced image is **equivalent, not identical**: its digest differs from `10ece680…` because of layer timestamps and the dependency install method.

## C4. Configuration

**What:**
- `inputs/railway-config.json`: builder, root directory, watch pattern, health check, restart policy, region and replicas, CPU and memory, domains;
- the 15 variable **names**, each with secret / non-secret, whether the worker reads it, and its purpose.

**What is not captured.** Variable values, secret or not: they were not read. Capturing the non-secret values is an owner action, done in the encrypted owner backup (`SECRETS_RECOVERY_PROCEDURE.md`).

**Fail-closed.** `br.py config-snapshot` refuses a secret entry that carries a value, and refuses credential-like text.

## C5. Database (Lovable Cloud / Supabase)

| Level | Status |
| --- | --- |
| Feature available | Lovable Cloud runs on Supabase; the DR runbook mentions daily backups (restorable within 14 days) and a monthly export. **DOCUMENTED ONLY.** |
| Enabled | NOT VERIFIABLE with the available tools |
| Backup actually taken | NOT VERIFIABLE |
| Backup intact | NOT VERIFIABLE |
| Restorable | NOT VERIFIED; no restore drill on record |

This mission does **not** export production data, since that needs specific owner authorization. Proposed, all owner actions:
1. Confirm in the Lovable panel the backup feature, retention and last backup time.
2. Run the monthly export to an encrypted, owner-controlled location.
3. Run the yearly local `pg_restore` drill from the DR runbook, on a disposable database, and record its result in `RESTORE_VALIDATION_REPORT.md`.

## C6. Storage (demo files)

- **Today:** bucket `demos` is private. No versioning, replication or lifecycle is visible to this project. **No independent copy exists.**
- **Do not copy everything** (mission rule). First decide a retention policy, which is an owner decision:
  - **Option A (default, R$0).** Accept that a lost object means a re-upload. The deduplication by SHA-256 keeps history consistent.
  - **Option B.** Keep an encrypted copy, owner-controlled, of demos for matches that matter (for example the last 30 days, or flagged matches). Size × count drives cost: 473 MB is a real demo size, so 100 demos is about 45 GB. This needs a storage destination and its cost approved.
- **Integrity reference.** Every upload has its SHA-256 (`demo_sha256`). A restored object is verified against it.

## C7. Jobs and queue

- **Never** back up the queue to replay it.
- Delivery is at-least-once, and the protocol guarantees at most one committed result per job (`docs/QUEUE_RECOVERY_PROTOCOL.md`).
- After any database restore, follow this sequence:
  1. Freeze: keep the worker unable to consume. Do not set the bridge on a new worker.
  2. List jobs `processing`, `queued` or `failed` with their dispatch, lease and ledger state, read-only.
  3. For each job whose RAW is committed, mark nothing and do not re-run it. The ledger `FINISHED` together with the committed RAW is the proof.
  4. For each job with no committed RAW **and** whose demo object still exists (SHA-256 matches), let the protocol's normal retry create a new dispatch. A new execution id per dispatch prevents replay confusion.
  5. For each job whose demo is gone, leave it failed with the existing error, and ask for a re-upload.
- This is planned only. It was not executed and production queues were not touched.

## C8. Manifest

- `backup-manifest.json` (spec in `BACKUP_MANIFEST_SPEC.md`) lists every artifact with its size and SHA-256, the components included and excluded, versions, images and the validation state.
- The manifest of backup `br1-20261211-4f7466ec` is versioned at `docs/backup-recovery/backup-manifest.json`.
- `br.py verify` checks:
  - the schema;
  - the commit;
  - the required components;
  - that every listed file exists with the same size and SHA-256;
  - that no unlisted file exists;
  - that no credential-like text is present.

## Retention and frequency

See `RPO_RTO_POLICY.md`.

| What | When |
| --- | --- |
| Code and dependency backup | At every worker release, and weekly by the CI drill |
| Image | At every approved worker release |
| Configuration | After every authorized Railway change |
| Database and storage | Per the provider, plus the owner's monthly export |
