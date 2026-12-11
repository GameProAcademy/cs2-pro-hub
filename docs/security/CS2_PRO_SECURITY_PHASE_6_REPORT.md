# CS2 PRO Security Program — Phase 6: parser, demos and upload sandbox (2026-12-10)

Scope: the whole demo ingestion path. Parser, demoparser2, RAW/CANONICAL contracts and metrics
were **not** changed. `/upload` was unfrozen by the owner for this phase.

## Pipeline (as built — read from code and production)

```
Browser /upload ── precheck (.dem, 1 KB–2 GB, SHA-256 streamed) ─┐
   │ 1. createDemoUpload (server fn, requireUploadAccess)        │
   │      └─ reserve_demo_upload (service role) ── INSERT uploads ── trigger uploads_quota (G1)
   │ 2. PUT bytes → Storage bucket `demos` (private, 2 GB cap)   path = {user_id}/{upload_id}.dem
   │      storage policies: own folder, *.dem, account_access_required_storage
   │ 3. enqueueDemoJob (server fn) → demoExists + size == declared + ranged read of 8 bytes (PBDEMS2\0)
   │      └─ enqueue_demo_job (service role)  → demo_jobs (queued)
   ▼
pg_cron / pipeline-cron ─► claim_next_demo_job (global concurrency) ─► worker (Railway)
Railway cs2-demo-parser (non-root uid 10001, Docker, 8 vCPU / 8 GB cap)
   ├─ auth: DEMO_PARSER_TOKEN, hmac.compare_digest (app→worker)
   ├─ download: HTTPS only, no redirects, streamed, ≤ MAX_DEMO_BYTES, ≤ declared size, 120 s
   ├─ per-job mkdtemp dir, file opened O_EXCL ("xb"), removed on every exit; orphan sweeper
   ├─ SHA-256 must equal the job's (app.py:128) · magic PBDEMS2 before the native parser
   ├─ parser in an isolated, killable child process (parse timeout 240 s)
   └─ results → app bridge /api/public/pipeline-worker/* (Bearer DEMO_PIPELINE_BRIDGE_SECRET,
      timingSafeEqual; job lease / execution ids; RAW chunk SHA chain) → RAW → CANONICAL
Retention (measured 2026-12-10): 55 demos (17 GB) are kept for reprocessing (parser upgrades); 12 of 67 jobs had their file removed by the cleanup jobs (`storage_deleted_at`); RAW/CANONICAL kept; 0 abandoned pending reservations.
```

## Trust matrix

| Input                          | Trusted?         | Control                                                                               |
| ------------------------------ | ---------------- | ------------------------------------------------------------------------------------- |
| File name                      | No               | display only; storage path is server-built; cleaned (`safeDemoFileName`)              |
| Declared size / SHA-256        | No               | size re-checked in Storage before queueing; SHA re-computed by the worker             |
| File bytes                     | No               | magic check app-side (ranged read) and worker-side; native parser isolated + timeouts |
| Upload/job ids from browser    | No               | owner checks (`user_id = caller`) + RLS; storage path prefix `{user_id}/`             |
| Session                        | Only if live     | `requireUploadAccess` → `caller_account_access()` ∈ {full, reactivation}              |
| Worker requests                | Only with secret | constant-time Bearer compare; failures recorded (`worker.auth_failed`)                |
| Browser (hybrid) parser output | No               | POC off unless flag; validator only, `persisted: false`, canonical BLOCKED            |

## Changes (PR "security(phase-6)")

| #   | Change                                                                                                                                                         | Why (evidence)                                                                                                                                              | Status                      |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| 1   | **G1** trigger `uploads_quota` (`20261211150000`): 20 reservations/h, 60/24 h, 5 open uploads; abandoned pending > 6 h stop counting; per-player advisory lock | `reserve_demo_upload` / `enqueue_demo_job` had no window (Phase 4 G1). Prod peak: 3/h, 6/day                                                                | VALIDADO EM TESTE (pgTAP 8) |
| 2   | `requireUploadAccess` on pipeline, identity and client-parser modules                                                                                          | they used plain `requireSupabaseAuth` and write with the service role → a revoked token (valid ≤ 1 h) or a session owing its 2nd step could reserve uploads | VALIDADO EM TESTE           |
| 3   | Size equality + CS2 magic (8-byte ranged read) before queueing                                                                                                 | empty/truncated/renamed files reached the worker queue                                                                                                      | VALIDADO EM TESTE           |
| 4   | File-name cleaning (path parts, control/bidi chars, 120 chars)                                                                                                 | display/log hygiene (path never derived from it)                                                                                                            | VALIDADO EM TESTE           |
| 5   | Events: `upload.rate_limited`, `upload.concurrency_limited`, `upload.rejected`, `worker.auth_failed`                                                           | Phase 9                                                                                                                                                     | VALIDADO EM TESTE           |
| 6   | Player messages for the new limits (5 languages)                                                                                                               | UX                                                                                                                                                          | VALIDADO EM TESTE           |

## Worker (Railway) — audited, not redeployed

Project `CS2 Pro Parser Worker`, service `cs2-demo-parser`, deploy `c372485e` (commit `4f7466e`),
health `/health`, restart ALWAYS, 1 replica (sfo), deploys gated by `watchPatterns`
(`.release-freeze-r5-8-17`). Hardening already present: non-root, per-job temp dir, killable child,
timeouts, size caps, HTTPS-only/no-redirect download, SHA + magic checks, 15 variables (2 secrets for
the two directions + limits/revision). **No change was needed**; redeploying the parser only to
touch it would add risk without benefit (Gate 6: NÃO APLICÁVEL for this mission).

## Isolation (A vs B) — evidence

- RLS sweeps (Phase 1) + pgTAP: B cannot read/modify A's uploads/jobs; storage paths are per-owner.
- Retry/cancel/reprocess server functions check `user_id = caller` before any service-role write.
- Signed URLs: read-only, 60 s (header check) / ≤ 10 min (worker download), one object.

## Residual

- Worker download URL host is not allowlisted (only the app, holding the token, can supply it) — low.
- Signed download URLs stay valid until expiry after a session ends (≤ 10 min) — accepted.
- Not executed in production: concurrency flood / malformed-file upload (non-destructive rule); covered by pgTAP/vitest.

Rollback: `DROP TRIGGER uploads_quota ON public.uploads; DROP FUNCTION public.uploads_quota_guard();` and revert the PR.
