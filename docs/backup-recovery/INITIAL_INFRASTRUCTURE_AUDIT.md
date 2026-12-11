# Backup & Recovery 1.0 — initial infrastructure audit (Phase A, read-only)

**Date:** 2026-12-11, 18:45–19:30 America/Sao_Paulo. **Auditor:** Claude (mission "PRODUCTION PARSER BACKUP & RECOVERY 1.0").

**Method.** Strictly read-only, using four sources:
- the GitHub repository at `main` = `9c8d3c03101ff0917e174af3942e94f5fb6bcc4e`;
- Railway MCP, read tools only: `list-projects`, `describe-environment`, `describe-service`, `list-deployments`, `get-logs`;
- Lovable MCP `get_database_status`;
- the existing runbooks.

**What was not done.** No resource was created or changed, and no SQL was run (the mission forbids SQL against Lovable). `list-variables` was **not** called, because it returns values; only variable *names* were read, through `describe-service`. The production domain `parser.gamepro.network` cannot be reached from this sandbox (HTTP 403 at the proxy), so `/version` was not read directly. The deploy logs confirm that it answers 200.

## Evidence classes

| Class | Meaning |
| --- | --- |
| `CONFIRMED` | Read directly from the live system or the code |
| `PARTIALLY CONFIRMED` | Part read live, part inferred |
| `DOCUMENTED ONLY` | Stated in a project document, not re-observed |
| `NOT VERIFIED` | Possible to check, but not checked yet |
| `NOT AVAILABLE` | Does not exist |
| `BLOCKED` | Cannot be checked within this mission's permissions |

## 1. What runs in production (Railway)

| Fact | Value | Class |
| --- | --- | --- |
| Project | "CS2 Pro Parser Worker" `aa2176ec-0e35-45f0-8cfa-9f8c0707dca4`, workspace "GamePro CS2" | CONFIRMED |
| Environment | `production` `2385d707-795d-4e32-a00b-0afaba0a9b7e`. It is the only environment listed. | CONFIRMED |
| Service | `cs2-demo-parser` `706fa246-a263-484f-a986-c74516be862b`, state live, `SUCCESS` | CONFIRMED |
| Domains | `cs2-demo-parser-production.up.railway.app` and the custom domain `parser.gamepro.network` | CONFIRMED |
| Source | repo `GameProAcademy/cs2-pro-hub`, branch `main`, root `services/cs2-demo-parser`, builder `DOCKERFILE` (`Dockerfile`), build environment V3 | CONFIRMED |
| Build trigger | `watchPatterns: ["/services/cs2-demo-parser/.release-freeze-r5-8-17"]`. A push to `main` builds only if that path changes. **That file does not exist** on `main`; only `.release-freeze-r5-8-16` does. In practice, deploys happen only when triggered on purpose (the deploy list shows each release as one `SKIPPED` automatic event plus one manual deploy). | CONFIRMED |
| Current deployment | `c372485e-b6b4-4209-8c6b-c4d16678b52d`, 2026-11-25T19:26:23Z, by GamePro, `SUCCESS`, "can redeploy · can roll back" | CONFIRMED |
| **Production commit** | **`4f7466ec448ed5736ca337224890cd56aae10b85`** (merge of #379, R-07 PR A). It is also the build argument written into `BUILD_INFO.json`. | CONFIRMED (build log) |
| Production code vs `main` | `git diff 4f7466ec origin/main -- services/cs2-demo-parser` is **empty**. Every worker file on `main` equals the deployed source. | CONFIRMED |
| Base image | `docker.io/library/python:3.12-slim@sha256:191083cdf6c7bda8c76158983163ead5d5cf7b77cf3033e805bb0f5296f51b4b` | CONFIRMED (build log) |
| Production image | `production-dpsjc.railway-registry.com/706fa246-…:c372485e-…`. Manifest digest `sha256:10ece6806aee6426ddc2bfd52991ed3ed2c2edab1fe059ea0b79b44a7f5e04fd`; config digest `sha256:c3a2fcba8332035220fedbdc0d1c1b882732d989281a8ec9486aaf8aff045cfc`; linux/amd64. | CONFIRMED (build log) |
| Image held outside Railway | None. The image exists only in Railway's private registry. | NOT AVAILABLE |
| Resources | `limitOverride`: 8 vCPU, 8,000,000,000 B memory. 1 replica in `sfo`. No volumes, no buckets, no TCP proxy. | CONFIRMED |
| Health check | `/health`, timeout 30 s; restart policy `ALWAYS`; runtime V2; IPv6 egress off; no pre-deploy command | CONFIRMED |
| Start command | No override in Railway; the Dockerfile `CMD` applies: `uvicorn app:app --host 0.0.0.0 --port ${PORT:-8080}` | CONFIRMED |
| Variables (names only, 15) | `DEMO_PARSER_TOKEN`, `DEMO_PIPELINE_BRIDGE_SECRET`, `DEMO_PIPELINE_BRIDGE_URL`, `DOWNLOAD_TIMEOUT_SECONDS`, `ENVIRONMENT`, `GATE_1E1_DEPLOY_NONCE`, `MAX_DEMO_BYTES`, `MAX_DEMO_SIZE_BYTES`, `MAX_PAYLOAD_BYTES`, `MAX_RESPONSE_BYTES`, `PARSER_BUILD_REVISION`, `PARSER_CONTRACT_VERSION`, `PARSER_REVISION`, `PARSER_TOKEN`, `PARSE_TIMEOUT_SECONDS`. No shared variables. **Values were not read.** | CONFIRMED (names) |
| Runtime activity | The deploy logs on 2026-12-11 show regular `GET /health` and `GET /version` returning 200. | CONFIRMED |
| Recent deploy history | 20 shown. Releases R5.8.25 → R-07 run 2026-11-13 → 2026-11-25. Two `FAILED` builds on 2026-10-28; the third build of the same commit succeeded. | CONFIRMED |
| Railway rollback | Offered for the current deploy; previous deploys are "can redeploy". | CONFIRMED (flags only, nothing exercised) |

## 2. Runtime dependencies

| Item | Value | Class |
| --- | --- | --- |
| `requirements.txt` | `fastapi==0.115.6`, `uvicorn[standard]==0.34.0`, `httpx==0.28.1`, `demoparser2==0.42.2`. Direct dependencies only; no hashes. | CONFIRMED |
| Lockfile / `pyproject.toml` | None | NOT AVAILABLE |
| Transitive versions in the production image | From the build log of deploy `c372485e`: `annotated-types 0.8.0`, `anyio 4.16.0`, `certifi 2026.11.20`, `click 8.5.1`, `demoparser2 0.42.2`, `fastapi 0.115.6`, `h11 0.16.0`, `httpcore 1.0.9`, `httptools 0.9.0`, `httpx 0.28.1`, `idna 3.20`, `numpy 2.5.5`, `pandas 3.1.1`, `polars 2.2.0`, `polars-runtime-32 2.2.0`, `pyarrow 26.0.1`, `pydantic 2.14.4`, `pydantic-core 2.50.5`, `python-dateutil 4.0.0`, `python-dotenv 1.2.4`, `pyyaml 6.0.4`, `starlette 0.41.3`, `tqdm 4.70.1`, `typing-extensions 4.16.0`, `typing-inspection 0.4.5`, `tzdata 2026.6`, `uvicorn 0.34.0`, `uvloop 0.23.0`, `watchfiles 1.3.0`, `websockets 17.4` (30 packages; pip 25.0.1). | CONFIRMED (build log) |
| Risk | The next rebuild of the same commit resolves transitive dependencies again from PyPI, and they float. Without hashes, nothing proves which files were installed. | — |

## 3. Code and history (GitHub)

| Item | Value | Class |
| --- | --- | --- |
| Files needed to rebuild the worker | the `Dockerfile`, `requirements.txt`, and the 17 runtime modules on the Dockerfile allowlist (`adapter.py` … `worker.py`). Tests and `requirements-dev.txt` are needed for validation only. | CONFIRMED |
| Last `main` commit touching the worker | `410597c1` | CONFIRMED |
| Worker release history (`git log 4f7466ec -- services/cs2-demo-parser`) | `ca8f31a0` R-07 revert/restore, `b8f28d95`, R5.8.31 `0a5bb689`, R5.8.30 `e0799dd7`, FACEIT `2796189c`, PM2 `94e2e2dc`, PM6 C `4b54acf1` / `14ccb9d8`, PM6 F `4d702b54`, R5.8.25 `169f2c5e` / `f9ef982a` (demoparser2 0.42.2) … | CONFIRMED |
| Attestation bridge (app side) | `src/lib/pipeline/durableBridge.server.ts` and `src/lib/pipeline/parser/remoteParser.server.ts`; last change `3f76cca2` (2026-12-10, security phase 6) | CONFIRMED |
| Worker CI | `.github/workflows/cs2-parser-worker-ci.yml`, `quality-gates.yml` (parser tests, image isolation build, F553 R11.2 execution), `parser-runtime-attestation.yml`, `queue-semantics-probe.yml` | CONFIRMED |
| Tags or releases for production deploys | None found | NOT AVAILABLE |
| Code backup outside GitHub | None known | NOT AVAILABLE |

## 4. Database, queue and storage (Lovable Cloud)

| Item | Value | Class |
| --- | --- | --- |
| Database | Lovable Cloud project `91478977-16c3-4839-ae28-6796024bcfc9`; `get_database_status`: enabled, stack `supabase` (PostgreSQL) | CONFIRMED |
| PostgreSQL version | Not readable without SQL | BLOCKED |
| Automatic backups | The DR runbook says "daily backup", restorable within 14 days, plus a monthly owner export. No tool available here shows whether backups are enabled, when the last one ran, or whether it can be restored. | DOCUMENTED ONLY → not confirmed |
| PITR | Unknown | BLOCKED |
| Last confirmed backup | Unknown | BLOCKED |
| Restore drill | The DR runbook describes a yearly local `pg_restore` drill. No record that it was ever run. | DOCUMENTED ONLY |
| Queue | PGMQ queue `demo_parse` (`pgmq.create('demo_parse')`; 18 migrations reference pgmq). Protocol in `docs/QUEUE_RECOVERY_PROTOCOL.md`: at-least-once delivery, at most one committed result per job, `retry_count`, `delivery_count`, lease and heartbeat, archive. **No dead-letter queue.** | CONFIRMED (code); live state BLOCKED |
| Jobs | `demo_jobs` (identity `id`, `upload_id`, `attempt_number`), `demo_job_dispatch_closures`, `demo_job_dispatch_failures`. H3E91 ledger `h3e91_execution_evidence_ledger` (execution identity per dispatch). | CONFIRMED (schema in migrations) |
| Persistence | RAW (`raw_evidence_artifacts`, `raw_evidence_chunks`, `raw_demo_evidence_reports`, `raw_admission_decisions`), HOT, CANONICAL (`canonical_mapping_*`, `canonical_match_quarantine`), `matches`, `match_*`, `match_metrics` | CONFIRMED (schema) |
| Demo storage | Supabase Storage bucket `demos` (private; RLS on `storage.objects` by `bucket_id = 'demos'`, last tightened in `20261210120000`). Uploads are linked by `storage_path`. Another private bucket, `r5-forensic-staging`, exists. | CONFIRMED (code); live configuration BLOCKED |
| Storage versioning, lifecycle, replication | Not exposed by Lovable; no independent copy | BLOCKED / NOT AVAILABLE |
| Logs | Railway logs, retention not read; `security_events` table | PARTIALLY CONFIRMED |

## 5. Summary matrix

| Component | Current state | Existing backup | Recovery proven | Risk |
| --- | --- | --- | --- | --- |
| Code | `4f7466ec` deployed; identical to `main` for the worker | GitHub only: history plus Railway's link to the commit | No | Low. GitHub is the single copy, with no tag marking the deployed commit. |
| Dependencies | 4 direct pins, 30 resolved; no lock or hashes | None (the build log is the only record) | No | **High.** A rebuild may silently pull other transitive versions (for example a new pandas or numpy). |
| Worker image | Digest `10ece680…` in Railway's registry | Railway only: rollback or redeploy flags | No (never exercised) | Medium. Locked to one provider; no copy outside Railway. |
| Railway configuration | Read above | None outside Railway | No | Medium. 8 vCPU / 8 GB, health check, domain, watch pattern exist only in the panel. |
| Secrets | 15 variable names, about 4 of them secret | Values held only by Railway and Lovable and by the owner | No | High if lost: the token pair must be set on both sides. |
| PostgreSQL | Lovable Cloud (Supabase) | Daily backup and monthly export: DOCUMENTED ONLY | No | **High, and not verifiable here.** |
| Storage | `demos` bucket, private | None independent | No | **High.** A lost object means asking the player to re-upload. |
| Demos | Inside `demos` | None independent | No | High (see above) |
| Jobs | `demo_jobs` plus dispatch tables | With the database | No | Medium. Recovery protocol exists; restoring the database repeats at-least-once deliveries. |
| PGMQ | `demo_parse` | With the database | No | Medium |
| Logs | Railway logs and `security_events` | Provider retention, unknown | No | Low to medium |
| Contracts | In the repository (RAW manifest, HOT limits, contract version 1, canonical inventory) | GitHub | No | Low |

## 6. Corrections to earlier documents

- `docs/QUEUE_RECOVERY_PROTOCOL.md` says "the deployed worker (`91aeee8`) does not contain this code". That is outdated: production now runs `4f7466ec`. Whether `4f7466ec` contains that protocol code was **NOT VERIFIED** in this audit; the runbook update is listed as an owner follow-up.
- The 14/10/2026 historical diagnosis (8 GB / 8 vCPU, Python 3.12-slim, demoparser2 0.42.2, queue `demo_parse`) **still holds** for all four facts.
