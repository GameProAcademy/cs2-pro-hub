# A2 Autopilot + Supabase Migration Readiness 1.0: final report

Date: 2026-12-12.

| | Result |
| --- | --- |
| **A2** | **BLOCKED** (waiting for the owner) |
| **Migration readiness** | **PREPARED** (not migrated) |

## 1. What was audited

GitHub:
- `main` at `59f39839`;
- PRs #604, #612, #619 (unchanged);
- PR #625 at `739fe96e` with green CI.

Lovable production, one READ ONLY summary:
- PG 17.6, 187.8 MB, 271 migrations;
- 11 cron jobs;
- 19.28 GB Storage;
- queue: live 0, archived 134, sequence 143;
- Auth: email only (10 identities), MFA 0.

Other:
- Railway (read-only): worker `c372485e`, sfo; no database credential.
- The owner's linked machine: no Docker or PG17 in the VM; auto mode blocked the tool install.
- The app's code, for migration compatibility.
- Official prices for Supabase, Neon, Railway and RDS.

See `AUTOPILOT_CURRENT_STATE.md` and `SUPABASE_MIGRATION_READINESS.md` §4.

## 2. What was automated

These steps now run in one idempotent command, `a2/autopilot.py run`:

- environment diagnosis;
- inventory adoption or import;
- export discovery;
- format detection (custom, tar, directory, gzip, plain-sql, unknown);
- manifest and SHA-256;
- two age/GPG copies with a device-independence check and decrypt test;
- gated isolated restore;
- PGMQ and structure validation (`run_a2.sh`);
- Auth and Storage audit;
- negative tests;
- secret scan;
- report.

The command stops at each owner step with a Portuguese instruction.

## 3. What was implemented

- `tools/data-layer-recovery/a2/autopilot.py` (stdlib).
- `tests/test_autopilot.py` (29 tests).
- A CI step running the autopilot in LAB mode.
- Six documents:
  - `AUTOPILOT_CURRENT_STATE.md`
  - `A2_AUTOPILOT_USER_GUIDE.md`
  - `SUPABASE_MIGRATION_READINESS.md`
  - `SUPABASE_MIGRATION_PLAN.md`
  - `SUPABASE_MIGRATION_VALIDATION.md`
  - this report
- Pointers added in `OWNER_ACTIONS.md`, `DATA_LAYER_RECOVERY_CHECKPOINT.md`, `A2_REAL_EXPORT_VALIDATION.md` and `SECURITY_AND_PRIVACY_AUDIT.md`.

## 4. What was tested (synthetic only)

CI run 48931692371 (Data Layer Recovery Lab, head `f3e6abc6`):

- 58 unit tests, no skips;
- lab 23/23;
- `run_a2.sh` and 15/15 negatives;
- the autopilot LAB run, where every check was true except `reconcileConsistent` (expected, because the anomalies are seeded);
- report scan PASS.

Locally: 58/58.

## 5. What was validated with real data

**Nothing.** No real export exists.

## 6. What remains blocked

| Item | Blocked on |
| --- | --- |
| A2 | Export, second device, Docker/PG17 on the owner's machine |
| Migration M2+ | Owner decisions, Supabase connector, paid project |

## 7. Owner interventions (short list)

1. Install Docker Desktop with WSL2 integration and the PostgreSQL 17 client, **or** approve installing the tooling in the linked VM. Auto mode blocked the micromamba download.
2. Ask Claude for the production inventory right before the export.
3. Generate and download the export in the Lovable panel.
4. Connect a pendrive or external HD, and create an age key.
5. Run `python3 tools/data-layer-recovery/a2/autopilot.py run …` (guide §4).
6. For migration:
   - connect the Supabase connector;
   - decide M0: paid plan, region, hosting path.

## 8. PR #625

Draft, open, updated with this mission's commits. Not merged.

## 9. Branches and commits

Branch `feat/data-layer-backup-recovery-1-0`:

| Commit | Content |
| --- | --- |
| `f3e6abc6` | autopilot, tests, CI |
| next commit | documents |

No other branch was changed. No history was rewritten.

## 10. CI

| Workflow | Run | Result |
| --- | --- | --- |
| Data Layer Recovery Lab | 48931692371 | success |
| Quality Gates | see PR | success (checked before publishing) |

## 11. Costs compared

Supabase Pro in sa-east-1 is estimated at:

| Scenario | Monthly |
| --- | --- |
| Today | US$25 |
| Moderate | ≈US$45 |
| High growth | ≈US$357 (+US$100 for PITR) |

Neon, Railway PostgreSQL and RDS sa-east-1 (≈US$25 for the database alone) would all require rebuilding Auth, the RPC layer and Storage. Railway has no South-America region.

## 12. Future architecture

Same app and same Railway worker. The backend moves to an owned Supabase Pro project in sa-east-1. The worker remains credential-free behind the app bridge.

Later option, to cut egress: raw demos in R2.

## 13. Remaining risks

- Sessions end at cutover.
- The Vault secret must be re-created.
- `authenticator` `pre_request` on hosted Supabase is untested.
- Storage bytes must be copied with hashes.
- Repo ≠ production for 3 functions (M1).
- "Remove database" in Lovable is irreversible and must never be used before M8.

## 14. Next steps

Owner items 1–5 → A2 PASS → M0 decisions → M1 repo fix → M2 staging.

## 15. Decisions that need authorization

- Paid Supabase project (cost, organization, region sa-east-1, configuration).
- PITR.
- Hosting path: a new Lovable project or self-hosting the app.
- Importing production data into it (M5).
- Cutover, deploy and domain (M6).
- Any deletion (M8).
- Merge of #625.
