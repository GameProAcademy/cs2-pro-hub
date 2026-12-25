# `demo_jobs` ↔ PGMQ ↔ Storage reconciliation

## 1. State in production — CONFIRMED (aggregates, 2026-12-12)

### Jobs and queue

| Item | Value |
| --- | --- |
| `demo_jobs` by status | processed 37, failed 18, blocked_raw_audit 11, cancelled 1 |
| Non-terminal jobs (`pending`, `processing`, `cancel_requested`) | **0** |
| Messages in `pgmq.q_demo_parse` | **0** |

So at the moment of the audit there is nothing in flight. A restore of a backup taken now would need no queue reconciliation.

### Other links

| Check | Result |
| --- | --- |
| Jobs without an upload | 0 |
| Uploads without a job | 4 |
| Processed jobs with a match | 37 / 37 |
| Failed jobs with a match | 1 |

## 2. The report

```bash
python3 tools/data-layer-recovery/dlr.py reconcile --dsn <LOCAL copy> --out reconcile.json
```

It is read-only, and it refuses non-local hosts.

| Finding | Meaning |
| --- | --- |
| `pendingWithoutMessage` | Pending job whose `queue_message_id` is not in the queue: it will never be claimed |
| `processingWithoutMessage` | Processing job whose message is gone |
| `processingLeaseExpired` | Worker died, or is late |
| `messagesWithoutJob` | Message whose job does not exist |
| `messagesForTerminalJobs` | Message whose job already ended |
| `staleDispatchMessages` | Message of an earlier dispatch |
| `processedWithoutMatch` / `processedMatchMissing` | Result not linked to a canonical match |
| `duplicateActiveJobsPerUpload` | More than one active job for an upload |
| `liveJobPathWithoutObject` | Demo file missing in Storage |
| `demoObjectsWithoutReference` | Orphan file |

`result` is `CONSISTENT`, or `ACTION_REQUIRED` with `proposedActions`. Proposals are text only; the tool never writes.

The same queries can be run read-only in production. In Lovable's SQL editor, as owner, the `SELECT` in `dlr.py` `RECONCILE_SQL` is plain read-only SQL.

## 3. Actions, mapped to official functions

| Finding | Action | Why it cannot duplicate |
| --- | --- | --- |
| `processingLeaseExpired` with an old heartbeat | `recover_stale_demo_jobs(n)` | Closes the old dispatch and opens a **new** one with a new execution identity. The old identity is never executed again (ledger plus `abandon` guards). |
| `messagesWithoutJob` / `messagesForTerminalJobs` / `staleDispatchMessages` | none: the next `claim` archives them | The claim checks `job.queue_message_id = message id` and the job status |
| `processed*` anomalies | investigate; never re-run automatically | Canonical unique keys would reject a duplicate, but the cause must be understood |
| Duplicate active jobs | investigate | `enqueue_demo_job` is idempotent per upload (proven: same job, no new message) |
| Missing file | `STORAGE_RESTORE_RUNBOOK.md` | — |
| `pendingWithoutMessage` | **gap**, §4 | — |

## 4. Gap: a pending job without a message

`dispatch_demo_parse_message` (trigger) sends a message only when a job **enters** `pending` or its `retry_count` changes. A job that is already `pending` and lost its message has no official way back.

### Lab-only reconstruction (proven)

Mirroring the trigger exactly:
1. Under `FOR UPDATE`, check that the job is `pending` and its message is absent.
2. Call `pgmq.send` with the trigger's payload.
3. Set `queue_message_id`, `dispatch_attempt` = `retry_count`, `dispatched_at`, and `delivery_count` = 0.

Results:
- A second attempt is refused (the message now exists).
- The job is then claimed exactly once.

This is **not** a production procedure. Running it in production is a write on production data. It needs:
- a dedicated, reviewed migration (for example `redispatch_pending_demo_job(job_id)`, service role only, with the same guards);
- approval in a separate mission.

### When this case can occur

- After a restore whose archive lacks the queue rows. Production's layout includes them (§PGMQ runbook 3).
- After a manual queue purge.

## 5. Lab evidence

The CI lab seeded every anomaly class in the source, backed up, restored and reconciled. See `RESTORE_VALIDATION_REPORT.md` §4.
- The same findings were reported before and after the restore, so state is preserved.
- After the actions, the report was clean.
- Every live job was claimed exactly once, and the orphan message was archived.
