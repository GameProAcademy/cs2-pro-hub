# Data layer restore validation report

## Two kinds of evidence

| Evidence | What it proves | Status |
| --- | --- | --- |
| **Laboratory (CI)** | The backup → restore → repair → validate → reconcile procedure works on this schema, built from the repository migrations, using production's exact PGMQ layout and synthetic in-flight state. | **PASS**: see "CI evidence" below |
| **Real production export** | The same on the real Lovable export | **NOT TESTED**: needs owner action A2 (personal data, writes into production Storage) |

## CI evidence (verified on GitHub, 2026-12-12)

| Run | Head | Tool code | Result | Artifact |
| --- | --- | --- | --- | --- |
| 48919914983 | `58f3cf50` | first fully green lab | 23/23 PASS | — |
| **48920704521** | **`f398497f`** | identical tool code to `58f3cf50` (`git diff 58f3cf50 f398497f` touches `docs/` only) | **23/23 PASS**; Quality Gates 48920704527 success | 16593128504 |
| 48924800210 | `57e527d6` | A2 tooling added | lab 23/23 PASS; `a2/run_a2.sh` all checks PASS except the expected `reconcileConsistent`; negative tests 15/15. Scan flagged an image version tag as an IPv4 address (false positive, fixed in `e2915c6b`). | 16594759686 |

Earlier lab runs on this branch (`8a194f8c` … `d7910786`) failed while the procedure was being developed. Their causes and fixes are recorded in the commit history.

**Figures in this report** are from run **48920704521** unless stated otherwise.

## Laboratory

### Setup

| | |
| --- | --- |
| Workflow | `.github/workflows/data-layer-recovery-lab.yml` |
| Script | `tools/data-layer-recovery/lab/run_lab.sh` |
| Assertions | `lab/assert_lab.py` |
| Evidence artifact | 16593128504 (run 48920704521), JSON only, 423 KB, 30 days. Contains no archive and no files. |
| Source | Supabase CLI 2.118.0 local stack: PostgreSQL **17.6**, pgmq **1.5.1**, both equal to production. Schema built only from `supabase/migrations` (279). |
| Target | A separate container from the same image, `docker run --network none` (network mode `none` confirmed), reached through a Unix socket. The restore went into fresh databases `recovery` and `recovery2`. |
| Credentials | Local stack defaults only. No secrets in the workflow. Nothing connects to Lovable, Railway or production Storage. |

### Synthetic state seeded in the source

`lab/seed_inflight.py` created these through the official functions:

| Label | State |
| --- | --- |
| `J_PENDING` | pending, with its message |
| `J_LIVE` | processing, live lease |
| `J_STALE` | processing; lease and heartbeat 31 min old |
| `J_LOST_MESSAGE` | pending; its message was removed |
| `ORPHAN_MESSAGE` | a message for a job that does not exist |
| `J_MISSING_FILE` | its demo file was removed from disk |
| (unreferenced file) | a file on disk that no job references |

**PGMQ membership.** It was set to production's layout. The local default was q/a/sequence/meta all members; it became q and a **not** members, sequence and meta members.

## 1. Backup — PASS

| Item | Value |
| --- | --- |
| Command | `pg_dump -Fc -Z 6` as `supabase_admin` |
| Archive | 2,277,819 B, sha256 `065ceb90e6b2248a9c1b99ef61d28c56340eef11…` |
| Table of contents | 3,062 entries; dumped from 17.6, format CUSTOM, gzip |
| Dump time | 0.44 s |
| Manifest | `dlr.py archive-manifest`, linked to the source inventory (2,837 objects, row counts) |
| `verify-archive` | OK |

**Negative tests:**

| Archive | Result |
| --- | --- |
| One byte flipped | refused: "archive SHA-256 differs from the manifest" |
| Truncated | refused: "archive size differs from the manifest" |

## 2. Restore and validation — PASS after the PGMQ repair

| Step | Result |
| --- | --- |
| `dlr.py restore` into empty `recovery` | `pg_restore` exit 0, **0 errors**, 1.32 s |
| pg_cron / pg_net in the copy | `pg_cron` **absent**, `net.http_request_queue` **absent**: no scheduled job can run |
| Compare source vs restored, before repair | **FAIL** (correctly):<br>• rows identical in every table except `pgmq.meta` (1 → 0);<br>• 1 strict difference, `grant pgmq.meta` (owner became `supabase_admin`) |
| Queue state before repair | 5 messages and identity kept. **Registration missing** (`meta` 0). **Sequence position lost** (`last_value` NULL). |
| `dlr.py pgmq-repair --apply` | `setval(…, 7)`; `ALTER TABLE pgmq.meta OWNER TO postgres`; register `demo_parse`. After: identity `a`, registered, owner `postgres`. |
| Compare after repair | **PASS**:<br>• 2,837/2,837 objects equal, 0 strict, 0 platform differences;<br>• row counts equal in all `public`, `pgmq` and `private` tables (310 rows) |
| `pgmq.send` + `pgmq.archive` (rolled back) | worked after the repair |
| Repeat restore into the used database | **refused** ("restore target is not empty") |
| Second restore into empty `recovery2`, then repair and compare | **PASS**: same result twice |

**Round-trip differences found and handled (evidence for the normalisations in `objects.sql`):**
- A `pg_dump` round trip re-prints CHECK constraints without redundant parentheses. 3 constraints were affected. They are compared by a parenthesis-insensitive hash, and equal there.
- Effective ACLs are equal; only the grantor or the explicit-versus-default form differed.
- Database-level settings are not in the archive. The lab reapplies the source's database settings (keys `app.settings.jwt_secret`, `app.settings.jwt_exp`; values not logged).

## 3. Pipeline functions on the restored copy — PASS

| Action (official function) | Result |
| --- | --- |
| `recover_stale_demo_jobs(30)` | recovered **1** job (`J_STALE`): closed and re-dispatched |
| Lab-only reconstruction of `J_LOST_MESSAGE` | done; a second attempt **refused** |
| `enqueue_demo_job` again for `J_PENDING`'s upload | **same job**, messages 6 → 6 |
| Drain with `claim_demo_parse_message` | 4 live jobs claimed **exactly once each**; the orphan message rejected as `stale_or_invalid_message` (archived); queue then `empty` |

## 4. Reconciliation — PASS

| Database | Findings |
| --- | --- |
| Source | `messagesWithoutJob`, `pendingWithoutMessage`, `processingLeaseExpired` |
| Restored, before actions | the **same three**: the in-flight state was preserved by the backup |
| Restored, after actions | **none** |

## 5. Queue guarantees on the restored database — PASS

The repository's own probes were run against `recovery2`.

| Probe | Result |
| --- | --- |
| `scripts/queue/queue_semantics_probe.py` | **12/12 PASS**: duplicate enqueue → 1 job and 1 message; single lease; fencing; terminal-only acknowledgement; bounded retries; superseded messages archived; ledger single terminal; client roles denied; RLS |
| `scripts/queue/recovery_protocol_probe.py` | **22/22 PASS**: the production durable consumer loop against the real queue functions and ledger, including the D3 crash scenarios (§7) |

## 6. Storage (synthetic files) — PASS

| Step | Result |
| --- | --- |
| Copy | per-file SHA-256 manifest + tar + tar SHA-256 (0.01 s) |
| Restore | into a new directory, both checksums verified (0.06 s) |
| `dlr.py storage-check` against the restored database | 5 references:<br>• **4 verified by size and SHA-256**;<br>• the simulated missing file reported (`J_MISSING_FILE`);<br>• 1 unreferenced file reported;<br>• 0 size or hash mismatches |

## 7. Disaster scenarios (mission D3)

All results are lab results.

| # | Scenario | Evidence | Result |
| --- | --- | --- | --- |
| 1 | Worker dies before processing | `crash_after_claim_before_any_execution_evidence` | PASS |
| 2 | Worker dies during the parse | `crash_during_parse_then_retry_reexecutes_with_a_new_identity` | PASS |
| 3 | Dies after the parse, before persisting | `completion_request_lost_before_commit_is_reexecuted_not_fabricated` | PASS |
| 4 | Dies after persisting, before the acknowledgement | `crash_between_result_commit_and_queue_acknowledgement`, `completion_acknowledgement_lost_after_commit_changes_nothing` | PASS |
| 5 | Message reappears | `stale_worker_that_lost_its_lease_cannot_complete…`; orphan or superseded message archived (§3) | PASS |
| 6 | Job resent | duplicate `enqueue_demo_job` → same job, no message (§3); probe duplicate-enqueue | PASS |
| 7 | Two workers, one job | `two_workers_one_job_one_execution` | PASS |
| 8 | File does not exist | `storage-check` reports it (§6) | PASS (detection). The worker's behaviour on a missing download was not run in this mission (`recovery_integration_probe.py` covers download kills; not executed here). |
| 9 | File exists, job does not | unreferenced file reported (§6); `demoObjectsWithoutReference` (unit test) | PASS |
| 10 | Job exists, message does not | detected; lab-only reconstruction; production gap documented | PASS in the lab / **GAP** in production |
| 11 | Database restored with incomplete jobs | §2–§4 | PASS |
| 12 | Queue rebuilt after the restore | `pgmq-repair` + drain + probes (§2, §3, §5) | PASS |

## 8. Timings measured in the lab (2.3 MB archive)

| Stage | Seconds |
| --- | --- |
| Dump | 0.44 |
| Target start (fresh container) | 6.19 |
| Restore | 1.32 |
| Validation (inventory + compare) | 0.35 |
| Storage copy / restore | 0.02 / 0.08 |

For production scale, see `RPO_RTO_MEASUREMENTS.md`.

## 9. Unit tests

`tools/data-layer-recovery/tests/test_dlr.py`: 29 tests (21 before A2), run in the CI job "Recovery tool tests" and locally with a throwaway PostgreSQL 16. They cover:
- non-local DSN refused;
- DSN with a password refused;
- composed SQL is read-only;
- injection refused;
- no overwrite;
- secret-like content refused;
- truncated or tampered inventory refused;
- strict, platform and normalised comparison;
- CLI exit codes;
- missing dependency;
- archive manifest and verify;
- corrupted, truncated and wrong-manifest archives;
- restore validated;
- repeated restore and used workdir refused;
- a corrupted archive refused **before** touching the target;
- an interrupted restore detected as FAIL;
- reconciliation findings and proposals;
- storage check (missing, size, hash, path escape);
- storage unavailable;
- PGMQ repair (dry run, apply, idempotent, incomplete restore refused, remote refused, injection refused).

A2 additions:
- READ ONLY guard on every composed query (a guarded write is rejected by PostgreSQL);
- format detection (custom / tar / gzip / plain SQL), with non-restorable formats refused;
- restore error classification and redaction (no e-mail or key values leak);
- report scanner (e-mail, bcrypt, IPv4; image tags not flagged);
- sanitized reconciliation without ids;
- compare fails on a different search path;
- post-restore check;
- CSV ingest.

## A2 scripts on the synthetic archive (CI)

`a2/run_a2.sh` and `a2/negative_tests.sh` run in CI after the lab, against the lab archive, as an owner would run them.

The 15 negative tests:
- corrupted, truncated, incompatible manifest, divergent hash;
- restore into a non-empty database, reused workdir;
- interrupted restore detected;
- PGMQ repair on an incomplete restore refused;
- sequence below archived ids repaired;
- missing extension detected as blocking;
- different session search path fails;
- remote DSN refused, DSN with a password refused;
- overwrite refused;
- original archive untouched.

This proves the owner scripts. It is **not** evidence about a real export (`A2_REAL_EXPORT_VALIDATION.md`).
