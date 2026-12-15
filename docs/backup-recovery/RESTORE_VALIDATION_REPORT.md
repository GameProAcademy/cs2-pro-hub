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
| Railway rollback of the production service | Forbidden on production | Not needed for the worker restore proof: recreation on a separate Railway service was proven by A5 (§7) |
| Byte equality of the wheels with the Railway image | No registry access | A read-only pull of the Railway image (action A6), if the owner wants it |

## 6. CI runs

| Run | Commit | Result |
| --- | --- | --- |
| Backup & Recovery Drill 48886056510 | `dca22797` | success: tool tests plus the drill, including the image |

| Backup & Recovery Drill 48887426337 | `07eb14b6` | success: backup 5.3 s; restore and validation 16.3 s; image 66.0 s, healthy 1.0 s, config `sha256:f95b763d…`; evidence artifact 16575136841 |
| Quality Gates 48887426558 | `07eb14b6` | success |

The runs on the final head are listed in the PR body and in `BACKUP_RECOVERY_CHECKPOINT.md`.

## 7. A5: Railway isolated recovery drill (owner-authorized, 2026-12-12)

**Authorization.** The owner authorized A5 on 2026-12-11 at 21:17 BRT, and the cleanup at 21:32.

**Isolation.**
- The service was created in a **separate, private, temporary project**, so it shared no private network or environment with production.
- It had **no variables, no volumes, no domains and no TCP proxy**.
- A test token was generated inside the container. It was never logged and never stored in Railway.
- The production service was not touched.

**Kit.** `tools/backup-recovery/railway-drill/` (Dockerfile, `selfcheck.py`, README).

### 7.1 Resources created

| Resource | Id | State now |
| --- | --- | --- |
| Project `br-a5-recovery-drill-temp` (private), environment `drill` | `dffd5add-1d77-45be-a99f-7e0ff3a51269` / `945858c8-e907-486b-9721-2debf3148b2a` | **Exists, empty**. Kept: deleting it needs a further owner authorization. |
| Service `br-a5-worker-restore` | `c5cdd332-fc1c-4e74-bba0-789914516964` | **Deleted** |
| Deployment | `d57c13cb-b442-4f45-a543-374bb6665302` (created 2026-12-12T00:22:28Z, SUCCESS, sfo, 1 replica, 2 vCPU / 2 GB) | Removed with the service |
| Git branch `drill/a5-railway-recovery-4f7466ec` | Commit `ecba2325af9b32abc2e9cc1d59a7467b52d1d811`: the backup commit `4f7466ec`, restored from the bundle, plus the drill kit, the backup lock and the manifests | **Deleted** (by the owner in GitHub, after Claude's two attempts were blocked by the session proxy) |

### 7.2 Provenance

- **Backup.** `br1-20261211-4f7466ec`. `verify` passed on all 35 artifacts.
- **Code.**
  - `restore-code` from the bundle restored 76 files at HEAD `4f7466ec`.
  - The drill commit was created inside that restored repository.
- **Build** (Railway build logs of deployment `d57c13cb`).
  - Base image: `docker.io/library/python:3.12-slim@sha256:191083cd…` (the production base digest).
  - Dependencies: `pip install --no-deps --require-hashes -r requirements.lock.txt` installed the 30 locked versions (demoparser2 0.42.2, pandas 3.1.1, uvloop 0.23.0, idna 3.20, …), with pip 25.0.1; `pip check` passed.
  - Image digest: `sha256:1d0957e56ef38afd6ade7f8135c5b81c19d6a0b0193973dd5da9a9b334ee3892`.
  - Config digest: `sha256:ffac27534e2fb638e9fdde200354cd0aaac24c96297072e378a5dfa2eb05e2ca`.

### 7.3 Results

All results come from the deploy log line `BR_A5_RESULT` (2026-12-12T00:23:19Z).

| Check | Result |
| --- | --- |
| Overall result | **PASS** (`failures: []`) |
| Bridge, token or database variables present | none |
| Process uid | 10001 (non-root) |
| Lock sha256 | `2a34a9e8…`, equal to the backup manifest |
| Runtime files vs the backup code manifest | 18/18 equal (17 modules plus `requirements.txt`) |
| Installed packages vs the backup lock | 30/30 equal |
| `BUILD_INFO.commit` | `4f7466ec448ed5736ca337224890cd56aae10b85` |
| `/health` | 200 |
| `/version` | 200: `build.commit 4f7466ec…`, `embedded: true`, `declared_revision_matches: true`; parser demoparser2 0.42.2; revision `git:4f7466ec…` |
| Preflight without token | 401 |
| Preflight with the test token | 200, `secretsIncluded: false` |
| Railway healthcheck | Succeeded at 00:23:23Z |

### 7.4 Timings

| Interval | Time |
| --- | --- |
| Deployment created → image built | 00:22:28 → 00:23:05 Z, ~37 s |
| Image built → container booted | 00:23:12 Z |
| Container booted → healthy (`startToHealthySeconds`) | 1.54 s |
| Self-check total | 3.01 s |
| Deployment created → Railway healthcheck OK | ~55 s |

### 7.5 Cost

The workspace is on the Hobby plan. Workspace usage, read with `get-bill`:

| When | Usage | Bill |
| --- | --- | --- |
| Before the drill | US$2.12 of US$5.00 included | US$5.00 |
| After the cleanup | US$2.12 | US$5.00 |

The observed additional cost is **US$0**: the roughly 25 minutes of a 2 vCPU / 2 GB container did not change the reported usage at cents precision.

### 7.6 Cleanup and read-only audit (2026-12-12, after the cleanup)

| Check | Evidence |
| --- | --- |
| Temporary service deleted | `delete-service` confirmed. `list-services` on `dffd5add` shows "No services found". |
| No temporary deployment | `list-deployments` on `dffd5add` shows "No deployments found" |
| No residual resources | `describe-environment drill`: 0 services, 0 volumes, 0 buckets, no shared variables, no staged changes. The service never had a domain or TCP proxy (`describe-service` before deletion: "Domains: none", "TCP proxies: none", "No variables defined"). |
| Branch removed | `git ls-remote origin 'refs/heads/drill/*'` is empty. `GET /repos/…/branches/drill/a5-railway-recovery-4f7466ec` returns 404 "Branch not found". |
| Production `cs2-demo-parser` intact | Latest deployment is still `c372485e` (SUCCESS, 2026-11-25T19:26:23Z, commit `4f7466ec`), with no newer deployment. Config is identical to the Phase A audit: pinned commit `4f7466ec`, root `services/cs2-demo-parser`, 8 vCPU / 8,000,000,000 B, 1 replica in sfo, `/health` with 30 s timeout, restart ALWAYS, the same 2 domains and the same watchPattern, no staged changes. The 15 variable names are equal to `inputs/railway-config.json`; the values were never read. |
| Residual | Only the empty project `br-a5-recovery-drill-temp` (no resources, no running cost). It remains until the owner decides. |

### 7.7 Limitations

- **Wheels came from PyPI, not from the backup wheelhouse.** The wheelhouse (145 MiB) was not uploaded. The wheels were downloaded from PyPI and accepted only if their sha256 matched the backup lock, so the bytes equal the backed-up wheels. The transport, however, was not the backup archive.
- **Code reached Railway through a GitHub branch.** The branch commit object came from the backup bundle; Railway has no tool here to upload a local archive.
- **The Railway build identity was set by build argument.** `BUILD_COMMIT_SHA` was the backup commit, not `RAILWAY_GIT_COMMIT_SHA`, which was the drill commit.
- **No demo was parsed on Railway.** Copying a demo to an external environment is not authorized. The parse probe remains proven in LAB (§2, E6).
- **The service was not tested behind a public domain.** None was created, by design. Every endpoint check ran inside the container against the worker on `$PORT`, and Railway's own healthcheck reached it over its network.
