# Production parser — dependency and recovery map (Phase B)

This map lists everything needed to bring back demo processing, layer by layer. For each item it says where it lives, how it is backed up and who can restore it.

**Legend for "Backup":**
- **B&R 1.0**: covered by the tools in this PR.
- **Provider**: covered only by Railway, Lovable or GitHub.
- **None**: no backup exists.

## Recovery surface at a glance

```
.dem ─► TUS upload ─► storage bucket `demos` (private) ─► demo_jobs + PGMQ `demo_parse`
      (Lovable Cloud: DB, storage, Edge/server functions, Secrets)
            │  durable bridge (DEMO_PIPELINE_BRIDGE_URL/SECRET) + parser token (PARSER_TOKEN ⇄ DEMO_PARSER_TOKEN)
            ▼
   Railway service cs2-demo-parser (image from services/cs2-demo-parser @ 4f7466ec)
            │  demoparser2 0.42.2 in a child process
            ▼
   RAW evidence → HOT payload → CANONICAL → Metrics Engine → app
```

Recovering the **worker** (B1–B4) does **not** recover the pipeline's **data** (B5). The two are separate problems.

## B1. Code

| Item | Where | Needed for | Backup | Restore proven |
| --- | --- | --- | --- | --- |
| Worker runtime modules (17 `.py` files on the Dockerfile allowlist) | `services/cs2-demo-parser/` @ `4f7466ec` | Running the worker | B&R 1.0: `git bundle` + per-file SHA-256 (76 files in the folder) | Yes, local and in CI |
| `Dockerfile`, `requirements.txt` | same | Building | B&R 1.0 | Yes |
| Worker tests, `requirements-dev.txt`, fixtures | same | Validating | B&R 1.0 | Yes: 603 tests pass on the restored tree |
| Bridge (app side) | `src/lib/pipeline/durableBridge.server.ts`, `src/lib/pipeline/parser/remoteParser.server.ts` | Queue → worker → DB | Provider: GitHub; deployed by Lovable from `main` | No (app restore is out of scope) |
| Database schema, RPCs, PGMQ and queue protocol | `supabase/migrations/` (279 files) | Jobs, RAW/HOT/CANONICAL | Provider: GitHub. The **applied** state lives only in Lovable Cloud. | No |
| CI that gates the worker | `quality-gates.yml`, `cs2-parser-worker-ci.yml`, `parser-runtime-attestation.yml`, `queue-semantics-probe.yml` | Release safety | Provider: GitHub | — |
| Operational docs | `docs/WORKER_DEPLOYMENT_RUNBOOK.md`, `docs/QUEUE_RECOVERY_PROTOCOL.md`, `docs/security/CS2_PRO_DISASTER_RECOVERY_RUNBOOK.md`, `docs/backup-recovery/` | Operators | Provider: GitHub | — |

## B2. Runtime

| Item | Value | Backup | Restore proven |
| --- | --- | --- | --- |
| OS and Python | Debian-based `python:3.12-slim@sha256:191083cd…`, linux/amd64 | Digest recorded. The image itself is Docker Hub's: **not copied**. | CI pulls it by digest (see the validation report) |
| Python packages | 30 exact versions (build log of `c372485e`) | B&R 1.0: wheelhouse (145 MiB) + `requirements.lock.txt` with SHA-256 per wheel | Yes. `pip install --require-hashes --no-index`, then `pip check`, then a version-by-version comparison. |
| demoparser2 | `0.42.2`, `cp312-manylinux2014_x86_64` wheel (Rust-native, bundles its own native code) | In the wheelhouse | Yes. The worker parsed the lab demo after the restore. |
| Native libraries | Inside the wheels (numpy, pyarrow, polars-runtime, pydantic-core, uvloop, httptools, watchfiles, pyyaml) and inside the base image (glibc) | Wheels: B&R 1.0. glibc: the base-image digest. | Yes for the wheels |
| Build tools | None at runtime (only wheels are installed) | — | — |
| Drift without the lock | A fresh resolve of `requirements.txt` on 2026-12-11 gives **pandas 3.1.2, uvloop 0.24.0, idna 3.22** instead of production's 3.1.1 / 0.23.0 / 3.20 | Prevented by the lock | Measured |

## B3. Infrastructure (Railway)

| Item | Value | Backup | Restore proven |
| --- | --- | --- | --- |
| Project, environment, service | `aa2176ec…` / `production 2385d707…` / `cs2-demo-parser 706fa246…` | B&R 1.0: `inputs/railway-config.json` | No. Recreating a service is an owner action (see the runbook). |
| Build | Dockerfile builder, root `services/cs2-demo-parser`, watch pattern `.release-freeze-r5-8-17` | Same | No |
| Deploy | health check `/health` (30 s), restart `ALWAYS`, 1 replica `sfo`, 8 vCPU / 8 GB, start command from the Dockerfile `CMD` | Same | Health check proven on the restored worker |
| Networking | `cs2-demo-parser-production.up.railway.app`, `parser.gamepro.network` (DNS at Hostinger) | Same (names) | No |
| Volumes | None | — | — |
| Production image | `sha256:10ece680…` in Railway's registry | Provider: Railway (rollback/redeploy). A **reproduced** image is built from the backup. | The reproduced image is checked in CI. Railway rollback is not exercised (forbidden on production). |

## B4. Secrets (names only)

See `SECRETS_RECOVERY_PROCEDURE.md`.

| Secret | Service | Paired with | Purpose |
| --- | --- | --- | --- |
| `PARSER_TOKEN` | Railway worker | App-side `DEMO_PARSER_TOKEN` (Lovable) | Auth of `/v1/parse` and `/v1/runtime/preflight` |
| `DEMO_PIPELINE_BRIDGE_SECRET` | Railway worker | App-side bridge secret (Lovable) | Durable bridge and H3E91 recorder |
| `DEMO_PARSER_TOKEN` | Railway (not read by the worker code) | — | Legacy copy of the app-side name |

`DEMO_PIPELINE_BRIDGE_URL` is not secret but sensitive: setting it, together with the secret, makes a worker consume the **real queue**.

## B5. Data

| Data | Where | Essential to restore the **service**? | Backup | Restore proven |
| --- | --- | --- | --- | --- |
| Jobs (`demo_jobs`, dispatch closures and failures) | Lovable Postgres | No. The worker is stateless. | Provider (documented only) | No |
| Queue `demo_parse` (PGMQ) | Lovable Postgres | No | Provider (documented only) | No |
| H3E91 ledger (`h3e91_execution_evidence_ledger`) | Lovable Postgres | No. It is needed for safe retries. | Provider (documented only) | No |
| RAW / HOT / CANONICAL, `matches`, `match_*`, `match_metrics` | Lovable Postgres | No. These are the product's data. | Provider (documented only); can be regenerated if the demo still exists | No |
| Demo files | Storage bucket `demos` | No, but they are the **source** for any regeneration | **None independent** | No |
| Worker temp files | `/tmp/parser` inside the container | No. They are deleted after each parse; orphans are swept at startup. | Not needed | — |

## B6. Contracts to preserve

| Contract | Source of truth | Protected by |
| --- | --- | --- |
| Input (`ParseRequest`: `job_id`, `attempt_number`, `upload_id`, `demo_sha256`, `file_size`, contract version) | `app.py`, `settings.py` (`DEFAULT_CONTRACT_VERSION = 1`) | Code bundle; worker tests on the restored tree |
| Output: RAW manifest, HOT payload (4 MiB target, 8 MiB hard cap), forensic contract v2 | `raw_artifact.py`, `hot_payload.py`, `raw_evidence.py`, `forensic_audit.py` | Same; parse output digest checked after restore |
| CANONICAL mapping inventory and field governance | `docs/reference/*`, `scripts/canonical_mapping_gate.py`, DB `canonical_mapping_*` | GitHub. DB rows: provider. |
| Identity (`demo_identity_decisions`, server-side) | DB | Provider |
| Events and capability catalog | `capability_catalog.py`, `docs/client-parser/event-capability-matrix.md` | Code bundle |
| Job states, retry semantics, idempotency | `docs/QUEUE_RECOVERY_PROTOCOL.md`; at-least-once delivery, at most one committed result; execution id per dispatch | GitHub. Applied functions: provider. |
| Build identity | `BUILD_INFO.json` + `PARSER_REVISION` / `PARSER_BUILD_REVISION` (`/version` → `declared_revision_matches`) | Checked on every restore |
