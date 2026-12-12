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

**Status: BLOCKED, waiting for the owner.** Simplest path: `A2_AUTOPILOT_USER_GUIDE.md` (one command, `autopilot.py run`, which stops at each owner step). The detailed manual guide remains in `A2_REAL_EXPORT_VALIDATION.md`.

| | |
| --- | --- |
| What | Confirm L1 backups; take a read-only inventory **immediately before** the export; export; download; manifest; **two encrypted copies, each verified**; restore and validate with `a2/run_a2.sh` and `a2/negative_tests.sh`; share only the scanned `shareable/` reports |
| Where | Lovable → More → Database → Manage → Backups / SQL / Settings; your own computer (Docker, PostgreSQL 17 client, Supabase CLI) |
| Who / permission | Owner, or someone who can manage project settings |
| Risk | The export contains **all personal data, including password hashes**, and the production scheduler secret. It never leaves your machine. |
| Done when | `run_a2.sh` verdict is PASS, or every failed check is explained; negative tests 15/15; scan PASS; both copies verified |

**Official order. Nothing is deleted:**
1. Confirm backups (metadata only; never click Restore).
2. Inventory immediately before the export (`dlr.py compose …`, READ ONLY).
3. Request the export in the panel.
4. Download it to your trusted machine.
5. Manifest and SHA-256.
6. `verify-archive`.
7. Two independent encrypted copies.
8. Verify both copies.
9. Restore one copy in the isolated environment.
10. Run all the tests.
11. Record the evidence.
12. **Only afterwards**, and as a separate decision of yours, you may delete the temporary export object from Lovable Storage. It is not part of A2 and not authorized by it.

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
