# Backup & Recovery 1.0 — restore validation report (Phase E)

**What was restored:** the **official worker** (code, dependencies, configuration description, reproduced image). It was restored into isolated environments only.

**What was NOT restored:** the database, storage, queue or jobs. Those restores are **not tested**; see §5.

**Environments:**

| Name | Host | Isolation |
| --- | --- | --- |
| **LAB** | Ubuntu 24.04 userland on Linux 6.18, 2 vCPU, 7.8 GiB; Python 3.12; PyPI reachable; Docker Hub **not** reachable from this sandbox, so no image build here | No production credentials; the bridge variables are refused |
| **CI** | GitHub Actions `ubuntu-latest`; Python 3.12.16; Docker available | Workflow `backup-recovery-validation.yml`; `contents: read`; no secrets |

## 1. Backup created

**Backup id:** `br1-20261211-4f7466ec` (LAB).

| Component | Result |
| --- | --- |
| Code | Commit `4f7466ec448ed5736ca337224890cd56aae10b85`, the one deployed on Railway (deployment `c372485e`). `repository.bundle`: 11,581,332 B, sha256 `8a9d151968b3e813…`, passes `git bundle verify`. 76 worker files hashed. |
| Dependencies | 30 wheels, the same file names as the production build log, 145 MiB. Lock sha256 `2a34a9e833ede42a574c894d8486d24844faa8afaeb1bc935de260d67d448d69`. |
| Configuration | `railway-config.json`: 15 variable names, 3 secret, no values |
| Manifest | 35 artifacts, 162,851,846 B; `verify` OK. Versioned copy at `docs/backup-recovery/backup-manifest.json`. |
| **Repeatability** | A second independent backup (LAB `drill-local`) produced **35 of 35 byte-identical artifacts**. CI produced the **same lock sha256** `2a34a9e8…`. |
| Time | 9.0 s (LAB), 6.8 s (CI) |

## 2. Restore and validation

**E1, code:**

| Run | Result | Time | Notes |
| --- | --- | --- | --- |
| LAB restore-1 | PASS | 1.4 s | HEAD = `4f7466ec…`; 76/76 file hashes equal |
| LAB restore-2 | PASS | — | Same checks |
| LAB drill | PASS | — | Same checks |
| CI (48886056510) | PASS | — | Same checks |

**E2, dependencies:**

| Run | Result | Time | Notes |
| --- | --- | --- | --- |
| LAB ×3 | PASS | 7.3–7.8 s | `pip install --no-index --require-hashes`; `pip check` OK; the 30 versions equal the production build, with nothing extra |
| CI | PASS | — | Same checks |

**E3, image:**

| Run | Result | Time | Notes |
| --- | --- | --- | --- |
| CI (48886056510) | PASS | build and check 69.6 s; start to healthy 1.0 s | `Dockerfile.restore` built only from the backup, with the base pinned to the production digest. File set and non-root user equal to the production image contract. `pip list` equal to the lock. |
| LAB | NOT RUN | — | Docker Hub blocked in this sandbox |

**E4, configuration:**

| Run | Result | Notes |
| --- | --- | --- |
| LAB and CI | PASS | Non-secret settings applied (`ENVIRONMENT=production`, `PARSER_REVISION` and `PARSER_BUILD_REVISION` = `git:4f7466ec…`) with an **independent, random test token**. No production secret was used. |

**E5, health and version:**

| Run | Result | Notes |
| --- | --- | --- |
| LAB ×4 | PASS | Start to healthy 0.5–1.0 s. `/version` → `build.commit 4f7466ec…`, `embedded: true`, `declared_revision_matches: true`, parser `demoparser2 0.42.2`, contract 1. Preflight: 401 without a token, 200 with the test token (`secretsIncluded: false`). |
| CI (venv and image) | PASS | Same checks |

**E6, parser** (LAB, ×4):

| Item | Value |
| --- | --- |
| Result | PASS |
| Entrypoint | the production one, `parse_demo_file_isolated` (killable child process) |
| Demo | authorized laboratory demo: cache, 112,183,291 B, sha256 `985f5b78…` |
| Time | 55.5–60.7 s |
| Output | 3199 events, 11 rounds |
| Location-independent output digest | `702bb664e5bfb883…`, **identical** across restores |

**Finding while validating E6.** The full output digest differs between restores. The forensic contract (`raw_evidence.forensic_contract_v2.capability_catalog.installed_runtime_surface.module_path` and the digests derived from it) embeds the **absolute install path** of demoparser2. That path differs between a venv and the production image. Every other byte is identical. This is recorded, not changed: the parser is out of scope.

**Worker test suite on the restored code and environment** (`pytest`, with the test tools added after validation):

| Run | Result |
| --- | --- |
| LAB | 603 passed, 16 skipped |
| CI | 603 passed, 16 skipped |

**E7, recovery simulation** (worker unavailable → recreate from backup → health → test parse):

| Step | LAB | CI |
| --- | --- | --- |
| Backup → verify | 9.0 s | 6.8 s |
| Restore code and environment, validate | 70.1 s, including the 59 s demo parse | 14.5 s (no demo) |
| Reproduced image build, check and start | — | 69.6 s + 1.0 s |
| Whole drill | 79 s | see the workflow run |

The Railway service itself was not recreated, because that is forbidden on production. The Railway part of RTO is the provider's and is untested (see the RPO/RTO policy).

**E8, database and storage:** **NOT TESTED.**
- No isolated copy of the database or of the storage was available.
- Creating one requires owner authorization: an export of production data.
- See §5.

## 3. Negative tests

22 unit tests, `tools/backup-recovery/tests/test_br.py`, run in LAB and CI:

| Case | Expected and observed |
| --- | --- |
| Incomplete backup (file deleted) | `verify` fails: `missing:` |
| Wrong checksum (file altered) | `sha256:` |
| Truncated bundle | `size:`; restore refused; no target left |
| Unlisted file | `unlisted:` |
| Invalid manifest (schema, components, bad JSON) | Fails |
| Missing tool (`git` absent) | `missing dependency: git` |
| Wheelhouse differs from production | `wheelhouse differs` |
| Missing configuration section | Fails |
| Secret value or credential-like text in the configuration | Refused |
| Overwrite of a backup directory or file | Refused |
| Restore into an existing path (repeat) | Refused |
| Interrupted restore | No target and no `.partial` left; a retry succeeds |
| Storage unavailable (file where a directory is expected) | Exit 1; nothing created |
| Write error or disk full during an atomic write | No file and no temp left |
| Validation with production bridge variables set | Refused |
| Validation with an environment restore lacking its completion marker | Refused |
| Manifest commit ≠ production commit | Refused |
| CLI failure | Non-zero exit and JSON error |

## 4. Dependency drift (reason for the lock)

Resolving `requirements.txt` without the lock on 2026-12-11 installs `pandas 3.1.2`, `uvloop 0.24.0` and `idna 3.22`. Production runs `3.1.1`, `0.23.0` and `3.20`. A plain rebuild today would therefore **not** reproduce production.

## 5. Not tested, and why

| Item | Why | What is needed (owner) |
| --- | --- | --- |
| Database restore | No access to Lovable backups; exporting production data needs authorization | §5 of the checkpoint, action A2 |
| Storage restore | No independent copy; no access | Actions A3 and A4 |
| Queue and job reconciliation after a database restore | Needs a restored database | After A2, on a disposable database |
| Railway rollback or service recreation | Forbidden on production in this mission | A planned drill on a **second** Railway service (action A5) |
| Byte equality of the wheels with the Railway image | No registry access | A read-only pull of the Railway image (action A6), if the owner wants it |

## 6. CI runs

| Run | Commit | Result |
| --- | --- | --- |
| Backup & Recovery Drill 48886056510 | `dca22797` | success: tool tests plus the drill, including the image |

The runs on the final head are listed in the PR body and in `BACKUP_RECOVERY_CHECKPOINT.md`.
