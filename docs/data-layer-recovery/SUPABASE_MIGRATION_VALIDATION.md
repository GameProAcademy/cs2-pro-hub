# Supabase Migration Validation

This document lists the checks that prove a migrated database equals the source. For each check it says how the check runs and what has been demonstrated so far.

Every result below comes from **synthetic data**. The CI laboratory takes a local Supabase stack (PostgreSQL 17.6, pgmq 1.5.1, seeded with fixtures that copy the production pgmq/cron layout) and restores it into a fresh, network-less container built from the same Supabase image. That is the same operation as moving a Lovable Cloud export into an owned Supabase project.

**Nothing here has been validated in production.**

## 1. Checks and their status

| # | Check | Tool | Synthetic CI | Real export (A2) | Owned project (M5) |
| --- | --- | --- | --- | --- | --- |
| V1 | Archive integrity: size, SHA-256, format, TOC | `dlr.py verify-archive` | PASS | pending owner | pending |
| V2 | Restore without blocking errors; every error classified and redacted | `dlr.py restore` | PASS | pending | pending |
| V3 | Schemas, tables, columns, constraints, indexes, functions, triggers, policies, grants, extensions, sequences: strict fingerprint equality | `dlr.py inventory` + `compare` | PASS (strict 0) | pending | pending |
| V4 | Row counts per table in `public`, `pgmq`, `private`, `auth`, `storage` | `compare --rowcounts` | PASS | pending | pending |
| V5 | PGMQ: `demo_parse` registered, identity, owner, sequence above every used id, send/archive works | `pgmq-repair`, `run_a2.sh` §5 | PASS | pending | pending |
| V6 | Jobs ↔ queue consistency | `dlr.py reconcile` | Seeded anomalies detected exactly (expected) | pending | pending |
| V7 | pg_cron jobs absent, pg_net queue empty, restore in database `recovery` | `post-restore-check` | PASS | pending | pending (M4: jobs recreated disabled) |
| V8 | `authenticator` `pgrst.db_pre_request` set; function present | `post-restore-check --require-pre-request` | PASS | pending | **[missing]** on hosted Supabase (M2) |
| V9 | Official queue probes (semantics, recovery protocol) on a second copy | `scripts/queue/*_probe.py` | PASS | pending | pending |
| V10 | Auth counts: users, confirmed, password hashes present, identities by provider, orphan identities, sessions, refresh tokens, MFA, one-time tokens, SSO, auth schema version | `autopilot.py validate` (`AUTH_QUERIES`) | PASS (`authAudited`, no divergence) | pending | pending |
| V11 | Storage: buckets (public, size limit, MIME), objects and bytes per bucket, objects without size, orphans, storage policies digest, storage schema version | `autopilot.py validate` (`STORAGE_QUERIES`) | PASS (`storageAudited`) | pending | pending |
| V12 | Storage file bytes: per-object presence, size and SHA-256 against `storage.objects` | `dlr.py storage-check` | PASS on lab fixtures | n/a (export has no bytes) | pending (M5) |
| V13 | Negative and resilience tests (15) | `negative_tests.sh` | 15/15 | pending | n/a |
| V14 | Shareable reports contain no secret or personal data | `dlr.py scan-reports` | PASS | pending | pending |
| V15 | Sign-in with a migrated **test** user's own password on the new project | manual, owner | not automatable on CI (needs hosted Auth) | n/a | pending (M5) |
| V16 | End-to-end: upload → queue → Railway worker → parser → metrics → app | manual, owner + Claude | n/a | n/a | pending (M5 preview, M6) |

## 2. CI evidence (synthetic)

| Run | Head | Result |
| --- | --- | --- |
| Data Layer Recovery Lab 48931692371 | `f3e6abc6` | success |

What that run established:

- **58 unit tests** (29 `dlr.py` + 29 autopilot) ran with **no skips**: `age` was installed, so the encrypt/decrypt round trip was exercised.
- The lab and `run_a2.sh`, together with `negative_tests.sh`: 15/15.
- The **autopilot in LAB mode** went `inventory` (adopted) → `inspect-export` → `restore --lab` → `validate --lab`. All checks were true except `reconcileConsistent`, which is false on purpose (seeded anomalies): `archiveVerified`, `restoreNoBlockingErrors`, `postRestoreSafe`, `pgmqRepaired`, `queueNoIdCollision`, `structureAndRowsEqual`, `probesPass`, `authAudited`, `storageAudited`, `noAuthStorageDivergence`, `negativeTestsPass`, `shareableScanPass`.
- An idempotent re-run of `inspect-export` reused the manifest.
- `report` returned `"a2": "LAB (synthetic archive: never counts for A2)"`.

Evidence artifact: `data-layer-recovery-lab-evidence` id 16598339040. It contains JSON only: `a2-autopilot/auth-storage-audit.json`, the autopilot report and status.

## 2.1 Physical independence of the two copies (simulated vs real)

| Evidence | Status |
| --- | --- |
| Decision logic, **simulated**: `tests/test_device_identity.py`, 26 tests. Covers: same-disk partitions, two disks, USB stick, OneDrive by Windows environment and by folder name, Google Drive virtual letter, mapped network drive, CIFS mount, interop disabled, Claude VM FUSE mounts, missing/generic/duplicate serials, failed or non-JSON Windows query, spanned volume, read-only query text, and disconnect proof pass and four failure modes | PASS locally |
| Real detection on the owner's WSL2 (`autopilot.py identify-device`) | **NOT VALIDATED**: owner step, guide §4.1 |

## 3. Staging results (M2)

Not run: no Supabase project exists, and the Supabase connector is not connected. This section is filled during M2.

## 4. Gaps the synthetic tests cannot close

1. Hosted-Supabase restrictions:
   - `ALTER ROLE authenticator`;
   - extension versions;
   - Vault key.
2. Auth panel configuration (not in the database).
3. Real Storage bytes (19.28 GB).
4. Real latency and egress.
5. Sign-in with migrated hashes on hosted Auth.

Each one is assigned to M2, M4 or M5 in `SUPABASE_MIGRATION_PLAN.md`.
