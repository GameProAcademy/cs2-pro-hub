# Plan — "CS2 PRO — PRODUCTION PARSER BACKUP & RECOVERY 1.0" (Phase I)

**Planning only.**

- This document creates no backup, changes nothing on Railway, Lovable, the database or production, and does not start the mission.
- It is built from the repository at `91a613c0` (read-only).
- The existing runbooks it relies on:
  - `docs/security/CS2_PRO_DISASTER_RECOVERY_RUNBOOK.md`
  - `docs/WORKER_DEPLOYMENT_RUNBOOK.md`
  - `docs/QUEUE_RECOVERY_PROTOCOL.md`
- Facts marked **(to verify)** come from documents, not from a live read. The future mission confirms them read-only, before writing anything.

**Goal of the future mission:** protect the official demo-processing engine (Python/FastAPI worker on Railway running demoparser2), and prove that it can be restored.

## I.1 Inventory of the official engine (what the mission must record)

| Item                      | Known from the repository                                                                                                                                                                                                                                                                                                                         | To collect, read-only                                                                                                                                  |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Source                    | `services/cs2-demo-parser/` in `GameProAcademy/cs2-pro-hub`                                                                                                                                                                                                                                                                                       | Commit currently deployed: `/version` endpoint and Railway deploy history                                                                              |
| Runtime                   | `FROM python:3.12-slim`; `uvicorn app:app` on `$PORT` (8080); non-root UID 10001; `TMPDIR=/tmp/parser`                                                                                                                                                                                                                                            | Exact base-image digest used by the current deploy                                                                                                     |
| Parser                    | `demoparser2==0.42.2` (`requirements.txt`; `settings.py` pins `PARSER_VERSION`)                                                                                                                                                                                                                                                                   | Wheel hash installed in the running image                                                                                                              |
| Dependencies              | `fastapi==0.115.6`, `uvicorn[standard]==0.34.0`, `httpx==0.28.1`. There is **no lockfile with hashes**, so transitive versions float.                                                                                                                                                                                                             | `pip freeze` of the deployed image (read-only, from logs or a disposable rebuild)                                                                      |
| Build                     | `Dockerfile` with a runtime file allowlist. `BUILD_INFO.json` records the commit from `RAILWAY_GIT_COMMIT_SHA` / `BUILD_COMMIT_SHA`                                                                                                                                                                                                               | Railway build logs                                                                                                                                     |
| Service                   | Railway project "CS2 Pro Parser Worker", service `cs2-demo-parser`, domain `parser.gamepro.network` **(to verify)**                                                                                                                                                                                                                               | Service config: region, replicas, resources, healthcheck path, restart policy                                                                          |
| Variables (names only)    | `ENVIRONMENT`, `PARSER_REVISION`, `PARSER_BUILD_REVISION`, `PARSER_TOKEN`, `PARSER_CONTRACT_VERSION`, `DEMO_PIPELINE_BRIDGE_URL`, `DEMO_PIPELINE_BRIDGE_SECRET`, `DEMO_PIPELINE_WORKER_ID`, `DEMO_QUEUE_POLL_SECONDS`, `DEMO_QUEUE_HEARTBEAT_SECONDS`, `DOWNLOAD_TIMEOUT_SECONDS`, `PARSE_TIMEOUT_SECONDS`, `MAX_DEMO_BYTES`, `MAX_PAYLOAD_BYTES` | Full list of variable **names** from Railway. **Values are never read into documents.** Secrets are recorded as "exists / owner / rotation procedure". |
| Endpoints                 | `GET /health`, `GET /version`, `GET /v1/runtime/preflight`, `POST /v1/parse` (`app.py`)                                                                                                                                                                                                                                                           | Health-check configuration in Railway                                                                                                                  |
| Contracts                 | Parse request bound to the authenticated job/upload/attempt envelope (AGENTS.md); RAW manifest (`raw_artifact.py`, `raw_manifest_audit.py`); HOT payload limits 4/8 MiB (`settings.py`); `DEFAULT_CONTRACT_VERSION = 1`                                                                                                                           | Contract versions currently in use, from DB rows (read-only query)                                                                                     |
| Queue                     | PGMQ queue `demo_parse` (`pgmq.create('demo_parse')`); recovery protocol (`20261011120000_demo_parse_recovery_protocol.sql`, `docs/QUEUE_RECOVERY_PROTOCOL.md`); visibility, archive and heartbeat                                                                                                                                                | Queue depth and age (read-only)                                                                                                                        |
| Database                  | Lovable Cloud project `91478977-…` (official); job and upload tables; RAW/HOT/CANONICAL tables; H3E91 execution ledger                                                                                                                                                                                                                            | Table list and row counts (read-only)                                                                                                                  |
| Storage                   | Private demo storage (TUS upload)                                                                                                                                                                                                                                                                                                                 | Bucket names, object counts and sizes (read-only)                                                                                                      |
| Logs and metrics          | Railway logs and metrics; `security_events`                                                                                                                                                                                                                                                                                                       | Retention period of each                                                                                                                               |
| Relationship with the app | Edge bridge (`DEMO_PIPELINE_BRIDGE_*`), token shared by both sides                                                                                                                                                                                                                                                                                | Which Edge Functions call or are called by the worker                                                                                                  |
| Deploy procedure          | `docs/WORKER_DEPLOYMENT_RUNBOOK.md`, phase 4 (second service first, smoke test, cutover, rollback)                                                                                                                                                                                                                                                | Date and commit of the last deploy                                                                                                                     |

## I.2 Backup strategy (three separate kinds)

| Kind                           | What                                                                                                                                           | How (proposed)                                                                                                                                                                                                                                                        | Where                                          |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| **Code**                       | Worker source and full Git history; Dockerfile; requirements                                                                                   | Already in GitHub. Add: a signed tag for each production deploy (`parser-prod-<date>-<sha>`), and a `git bundle` of the repository kept by the owner.                                                                                                                 | GitHub plus an owner-controlled encrypted copy |
| **Build artifacts**            | Exact dependency set; demoparser2 0.42.2 wheel; base image                                                                                     | A pinned lockfile with hashes (`pip-compile --generate-hashes`), proposed for review. A wheel archive (`pip download`) and the base-image digest kept beside the tag. Optionally a container image pushed to a free registry (GHCR) and **built by CI**, not by hand. | GHCR / an owner archive                        |
| **Configuration (non-secret)** | Railway service settings; variable names and non-secret values; healthcheck; domain and DNS records                                            | Exported to a document in the repository (`BACKUP_RECOVERY_INVENTORY.md`), with **no secret values**                                                                                                                                                                  | Repository                                     |
| **Secret inventory**           | Name, purpose, owner, where it is set (Railway / Lovable), rotation steps; for example the pair `PARSER_TOKEN` / `DEMO_PIPELINE_BRIDGE_SECRET` | A document only. Values stay in the providers and in the owner's password manager.                                                                                                                                                                                    | Repository (names only)                        |
| **Data**                       | Job, queue, RAW/HOT/CANONICAL rows; demo objects                                                                                               | Database: Lovable daily backups (the DR runbook says ≤ 14 days, **to verify**) plus the monthly owner export. Demo objects: no independent backup exists today; this is a gap (see risks).                                                                            | Lovable / the owner's encrypted disk           |
| **Operational docs**           | Runbooks, contracts, processing settings                                                                                                       | Already in the repository; the mission links and dates them                                                                                                                                                                                                           | Repository                                     |
| **Version evidence**           | `/version` output, `BUILD_INFO.json`, deploy id, image digest                                                                                  | Captured at each deploy into the checkpoint                                                                                                                                                                                                                           | Repository                                     |

## I.3 Recovery procedures to write and test

1. **Bad version:** a Railway rollback to the previous deploy, or a redeploy of a tagged known-good commit. The first deployment of a new build goes to a second service (runbook phase 4.2).
2. **Restore an earlier image:** from the tag, the hashed lockfile and the wheel archive, rebuild and compare `/version` and the `pip freeze` of the image.
3. **Restore configuration:** recreate the variables from the inventory. Secrets are re-entered by the owner; the pair is rotated together.
4. **Recover the worker:** health check, then preflight, then a parse of a synthetic or known demo **in a disposable environment**.
5. **Recover the queue:** apply `QUEUE_RECOVERY_PROTOCOL.md`. Jobs stay queued while the worker is down; recovery must not re-run the parser for already-committed RAW.
6. **Detect stuck jobs:** query job age, visibility and heartbeat (read-only); the thresholds come from the protocol.
7. **Avoid duplicate processing:** keep using retry idempotency bound to job/upload/attempt; verify it with the R11 matrix evidence.
8. **Avoid data loss:** never restore over production to test (DR runbook rule); "committed RAW before FINISHED" stays enforced.
9. **Validate integrity after restore:** the `VALIDATE` checklist of the DR runbook, plus a RAW manifest audit of a re-parsed demo against its stored digest.

## I.4 Restore tests (mandatory in the future mission)

A backup counts only once a restore from it has been **executed and checked**. All tests run in an isolated environment:

- a separate Railway service with no production domain and no production variables;
- or a local Docker build;
- a disposable PostgreSQL for queue and DB tests (as in `docs/WORKER_DEPLOYMENT_RUNBOOK.md` §B).

| Test                                                     | Pass condition                                                                     |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Rebuild the image from tag + lockfile + wheel archive    | `/version` commit and `pip freeze` equal the recorded ones                         |
| Parse a known demo on the restored image                 | RAW digest equal to the production RAW digest of the same demo, compared read-only |
| Config restore from the inventory                        | Preflight passes. No secret was written to any document.                           |
| Queue recovery drill on a disposable database            | Stuck, duplicate and expired cases behave as the protocol matrix says              |
| DB export restore drill (yearly drill in the DR runbook) | Table count and row counts match the source snapshot                               |

## I.5 RPO and RTO (proposed; must be measured before they are promised)

| Asset                 | Proposed RPO                                                                            | Proposed RTO                                              | Basis and limits                                                                                         |
| --------------------- | --------------------------------------------------------------------------------------- | --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Worker code and image | 0, every deploy is a commit                                                             | ≤ 30 min (rollback or redeploy of the tagged commit)      | Railway rebuild time must be measured; a PyPI outage or yanked wheel affects it, hence the wheel archive |
| Worker configuration  | 0 for names and non-secret values (in the repo); secrets depend on the owner            | ≤ 30 min, plus owner time to re-enter secrets             | Needs the owner present                                                                                  |
| Queue state           | Same as the database                                                                    | Recovers with the database                                | Lives in Postgres (PGMQ)                                                                                 |
| Database rows         | ≤ 24 h (daily backup) **to verify on the Lovable plan**; ≤ 1 month with the export only | Hours; depends on Lovable support or the in-place restore | Not controlled by this project; no point-in-time recovery is known                                       |
| Demo objects          | **No backup**: a lost object needs the player to re-upload                              | —                                                         | Gap. Proposal to evaluate: periodic export or a cold copy, within budget R$0                             |

No figure here is a guarantee: the current infrastructure offers none of these.

## I.6 Deliverables of the future mission

- `docs/client-parser/BACKUP_RECOVERY_INVENTORY.md`
- `docs/client-parser/BACKUP_RECOVERY_STRATEGY.md`
- `docs/client-parser/BACKUP_RECOVERY_RUNBOOK.md`
- `docs/client-parser/BACKUP_RESTORE_VALIDATION.md` (with the I.4 evidence)
- `docs/client-parser/BACKUP_RECOVERY_CHECKPOINT.md`

## Prerequisites, risks and approval criteria

**Prerequisites:**

- owner approval to start;
- read-only access to Railway and Lovable confirmed;
- a disposable environment for the restore tests;
- the owner available for secret re-entry drills.

**Risks:**

- touching production by mistake (mitigation: read-only tools, a second service, no production domain);
- secret exposure in documents (mitigation: names only, plus review);
- false confidence from an untested backup;
- floating transitive dependencies;
- demo objects without backup;
- Lovable backup retention unknown.

**Approval criteria:**

- inventory complete, with no secret values;
- every backup kind restored at least once in isolation, with the I.4 pass conditions met;
- RPO and RTO measured, not assumed;
- the runbook reviewed by the owner;
- zero production changes.
