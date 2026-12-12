# Owner actions: Data Layer Backup & Recovery 1.0

Each action is specific. **Nothing here was executed by Claude.** Never paste a secret, password, export or dump into chat, GitHub, CI or any AI tool.

## A1: Railway worker variables (carried over from Backup & Recovery 1.0)

| | |
| --- | --- |
| What | Store the **15** name=value pairs of the Railway service `cs2-demo-parser` in a password manager (or an encrypted file) |
| Where | Railway → project *CS2 Pro Parser Worker* → `cs2-demo-parser` → Variables → *Raw editor* (read only, do not edit) |
| Who / permission | Owner, Railway project admin |
| Risk | Exposure if done on an untrusted device. Do not screenshot. |
| Done when | Your manager holds 15 entries whose **names** match the checklist below exactly. Count them; do not send values to anyone. |

Checklist of names (no values):
1. `DEMO_PARSER_TOKEN`
2. `DEMO_PIPELINE_BRIDGE_SECRET`
3. `DEMO_PIPELINE_BRIDGE_URL`
4. `DOWNLOAD_TIMEOUT_SECONDS`
5. `ENVIRONMENT`
6. `GATE_1E1_DEPLOY_NONCE`
7. `MAX_DEMO_BYTES`
8. `MAX_DEMO_SIZE_BYTES`
9. `MAX_PAYLOAD_BYTES`
10. `MAX_RESPONSE_BYTES`
11. `PARSER_BUILD_REVISION`
12. `PARSER_CONTRACT_VERSION`
13. `PARSER_REVISION`
14. `PARSER_TOKEN`
15. `PARSE_TIMEOUT_SECONDS`

## A2: Lovable Cloud database: confirm backups, export, restore drill

| | |
| --- | --- |
| What | (1) Confirm L1 backups. (2) Run one export. (3) Restore it in a disposable database with the provided tools. (4) Share only the non-personal reports. |
| Where | Lovable project → More → Database → Manage → Backups / Settings; a local machine with Docker |
| Who / permission | Owner, or someone who can manage project settings |
| Risk | The export contains **all personal data, including password hashes**, and is saved into production Storage. Treat it as a secret. |
| Done when | See below |

Steps:
1. **Backups page.** Write down:
   - backups enabled (yes/no);
   - number of restore points;
   - latest backup time (UTC).
2. **Inventory** (read-only SQL in Manage → SQL): run `dlr.py compose summary`, `compose objects` and `compose rowcounts`, then save the three results.
3. **Export.** Settings → Export project data → Export data → Start export. Download the file from More → Storage, on your encrypted machine only.
4. **Delete the copy in Storage.** After step 6 succeeds, delete the export object from Lovable Storage.
5. **Manifest:** `dlr.py ingest …` then `dlr.py archive-manifest …` (`DATABASE_BACKUP_RUNBOOK.md` §1).
6. **Restore drill:**
   - `supabase start` in an empty folder, then `CREATE DATABASE recovery`;
   - `dlr.py restore …`;
   - reapply database settings (`DATABASE_RESTORE_RUNBOOK.md` §4.1);
   - `dlr.py pgmq-repair … --min-next-id 143 --apply`, using the latest value from your inventory;
   - `dlr.py inventory … --rowcounts`, then `dlr.py compare … --rowcounts`, then `dlr.py reconcile …`.
7. **Encrypt and store** the export twice (`DATABASE_BACKUP_RUNBOOK.md` §5).
8. **Share only** `restore-report.json`, `compare.json`, `reconcile.json` and the timings. They contain counts and hashes, no rows.
9. **Delete** the local restored database.

**Done when** all three hold:
- `compare.result` is PASS;
- `reconcile.result` is CONSISTENT, or the findings are explained;
- two encrypted copies exist with their SHA-256 recorded.

## A3: Demo storage policy: choose A or B

| | |
| --- | --- |
| What | Decide between **A** (no independent copy; players re-upload) and **B** (encrypted copy of selected demos). Comparison in `STORAGE_RETENTION_POLICY.md` §5. |
| Where | Write the decision here, in this file, under "Decisions" |
| Who | Owner |
| Risk | A: demos nobody keeps are lost if Storage is lost; results stay in the database. B: an extra copy of user files to protect, and to delete on schedule. |
| Done when | The decision is recorded, including the scope for B: all demos, or only the 12 not yet eligible for deletion. |

**Note.** 43 of the 55 stored demos (14.0 GB) are already eligible for deletion under `demo-retention-v1`.

## A4: Backup destination (only if B)

| | |
| --- | --- |
| What | Choose the destination (for example Backblaze B2 or Cloudflare R2, private, versioned), the key custodian, and approve the monthly cost. At 18.2 GB this is under US$ 1 per month at list price. |
| Who | Owner (creates the account and keys; Claude must not) |
| Done when | One object restored and its SHA-256 matched to `demo_jobs.demo_sha256` (`STORAGE_RESTORE_RUNBOOK.md` B) |

## A5: Specific approvals still open

| # | Request | Reason | Risk | Expected result |
| --- | --- | --- | --- | --- |
| A5.1 | Approve a separate mission for a reviewed migration `redispatch_pending_demo_job` (service role only) | Closes the only reconciliation gap: a pending job that lost its message (`DEMO_JOBS_RECONCILIATION.md` §4) | A production schema change (a new function; no data change) | A pending job without a message can be re-dispatched with the same guarantees as the trigger |
| A5.2 | Decide what happens to the empty Railway project `br-a5-recovery-drill-temp` | Kept since A5; no resources | none | Kept or deleted by the owner |
| A5.3 | Confirm the scheduled job that runs demo retention cleanup, or decide to leave it off | No `pg_cron` job for demo cleanup was found; 43 demos are due | Deleting demos is irreversible (that is the policy's intent) | Documented decision |

## Decisions

*(owner fills in)*

| Date | Action | Decision | Evidence |
| --- | --- | --- | --- |
| | | | |
