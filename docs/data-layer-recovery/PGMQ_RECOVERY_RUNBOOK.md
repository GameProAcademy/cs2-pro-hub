# PGMQ `demo_parse` recovery runbook

## 1. The queue in production — CONFIRMED (read-only, 2026-12-12)

| Item | Value |
| --- | --- |
| Extension | pgmq **1.5.1** |
| Queues (`pgmq.meta`) | `demo_parse` only: not partitioned, logged, created 2026-09-14 |
| `pgmq.q_demo_parse` | 0 messages (`queue_length` 0, `total_messages` 143) |
| `pgmq.a_demo_parse` | 134 archived; newest 2026-12-08T08:34Z; highest id 143 |
| Sequence `q_demo_parse_msg_id_seq` | last value 143. `msg_id` is `GENERATED ALWAYS AS IDENTITY`. |
| Extension membership | `pgmq.meta` and the sequence **are** extension members. `q_demo_parse` / `a_demo_parse` **are not**. |
| Dispatch closures | 3 `abandoned_execution`, 4 `delivery_limit` |
| `cron` | `cs2-demo-pipeline` every minute (drives the pipeline) |

## 2. Lifecycle (from the code on `main`; behaviour proven by the existing probes)

`upload → reserve_demo_upload → enqueue_demo_job → INSERT demo_jobs(status pending) → trigger dispatch_demo_parse_message → pgmq.send(job_id, upload_id, sha256, attempt) → worker claim_demo_parse_message (lease + vt) → heartbeat_demo_parse_message → parse (H3E91 ledger: intent, start, terminal) → RAW chunks → persist (finish_demo_job_processed / persist_canonical_observation) → finalize_demo_parse_message (archive, only when the job is terminal)`

Guarantees, as observed by `scripts/queue/queue_semantics_probe.py` and `recovery_protocol_probe.py`:
- Delivery is **at least once**; exactly-once execution is not claimed.
- One active lease per job.
- A stale holder is refused.
- A message is acknowledged only after a terminal state.
- Retries are bounded (`max_retries`).
- A delivery cap of 3 per dispatch.
- One execution identity per dispatch.
- At most one committed result per job: canonical unique keys plus the ledger.
- Superseded or invalid messages are archived, never executed.

In this mission, both probes were also run **against a restored database** (12/12 and 22/22 PASS, `RESTORE_VALIDATION_REPORT.md` §5). The guarantees survive a backup and restore.

## 3. What a logical backup does to the queue — PROVEN in the lab

The lab reproduces production's extension membership exactly (`seed_inflight.py`).

| After a plain `pg_restore` | Effect |
| --- | --- |
| Queue and archive **rows** restored, consistent with `demo_jobs` (same snapshot) | good: no loss, no extra message |
| `pgmq.meta` row for `demo_parse` **missing** | `pgmq.list_queues()` / `metrics_all()` do not see the queue. Monitoring and anything iterating over registered queues misses it. |
| Sequence position **reset** (the sequence is an extension member, so its `SEQUENCE SET` is not dumped) | New messages restart at id 1 and can collide with ids already present in the archive. In production every id up to 143 has been used. |
| `msg_id` identity | kept (dumped with the table) |

**Repair (restore target only).**

```bash
dlr.py pgmq-repair --dsn … --queue demo_parse --min-next-id <inventory.pgmqSequences.q_demo_parse_msg_id_seq> --apply
```

The repair is idempotent; a dry run without `--apply` prints the steps. It:
1. re-registers the queue;
2. keeps or adds the identity;
3. restarts the sequence above `max(live, archive, manifest)`.

## 4. Rebuilding the queue after a database restore

1. **Restore** (`DATABASE_RESTORE_RUNBOOK.md`), then run `pgmq-repair`.
2. **Do not start a worker yet.** Run `dlr.py reconcile` (`DEMO_JOBS_RECONCILIATION.md`).
3. **Handle each finding with the official mechanism:**
   - **Dead worker** (`processing`, lease expired): `SELECT public.recover_stale_demo_jobs(<minutes>)`. It closes the dispatch, records it in `demo_job_dispatch_closures` and opens a new dispatch while `retry_count < max_retries`.
   - **Message without a job, or for a terminal or superseded job:** nothing to do. `claim_demo_parse_message` archives it as `stale_or_invalid_message` and never executes it.
   - **Pending job without a message:** see `DEMO_JOBS_RECONCILIATION.md` §4. There is no official function for this case today.
4. **Start one worker** in the restored environment, then verify `reconcile` returns `CONSISTENT`.

## 5. Never

- Never replay archived messages.
- Never `pgmq.send` a message for a job whose execution ledger shows `STARTED` or `FINISHED`; the claim and reconcile functions decide that.
- Never consume or publish on the production queue for a test.
