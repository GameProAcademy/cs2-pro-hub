# CS2 PRO Security Program — Phase 10: backups, recovery and continuity (2026-12-10)

Everything below was read from the official systems (no restore, no export, no reset was run).

## Inventory

| Asset                                                                      | Where                                                    | Size / count (2026-12-10)            | Class                                                      | Backed up by                         |
| -------------------------------------------------------------------------- | -------------------------------------------------------- | ------------------------------------ | ---------------------------------------------------------- | ------------------------------------ |
| Accounts (auth.users, sessions, factors)                                   | Lovable Cloud DB                                         | 10 users                             | persistent                                                 | daily DB backup                      |
| Profiles, roles, teams, invites, notifications, consents, terms            | DB (`public`, 141 tables)                                | DB 177 MB                            | persistent                                                 | daily DB backup                      |
| Matches, rounds, metrics, CS2 PRO Score, Player DNA, Arsenal, Match Result | DB                                                       | 25 matches                           | persistent; **re-derivable** from RAW/demos via the parser | daily DB backup                      |
| Coach conversations                                                        | DB                                                       | 260 messages                         | persistent                                                 | daily DB backup                      |
| Jobs, reservations, queues, delivery logs, security events                 | DB                                                       | 67 jobs                              | operational / temporary                                    | daily DB backup                      |
| Demo files                                                                 | Storage `demos`                                          | 55 objects, 17 GB                    | source evidence; re-uploadable by the player               | **not** in DB backups                |
| RAW evidence chunks                                                        | Storage `cs2-raw-evidence`                               | 4 738 objects, 581 MB                | derived, re-generable from demos                           | **not** in DB backups                |
| Forensic staging                                                           | Storage `r5-forensic-staging`                            | 1 object, 452 MB                     | temporary                                                  | none needed                          |
| Avatars / team media                                                       | Storage                                                  | 0 objects now                        | persistent (small)                                         | **not** in DB backups                |
| Schema                                                                     | `supabase/migrations` (GitHub)                           | 277 files; 269 registered            | code                                                       | GitHub                               |
| App code, worker code, CI                                                  | GitHub `GameProAcademy/cs2-pro-hub`                      | —                                    | code                                                       | GitHub (+ Lovable history)           |
| Worker runtime                                                             | Railway `cs2-demo-parser`                                | deploy `c372485e` (commit `4f7466e`) | infra                                                      | rebuildable from GitHub (Dockerfile) |
| Secrets                                                                    | Lovable Cloud secrets, Railway variables, GitHub secrets | names only documented                | config                                                     | **never exported** — rotate on loss  |
| DNS                                                                        | Hostinger (`dns-parking.com`)                            | A → Lovable, CNAME parser → Railway  | config                                                     | owner account                        |

## Backups actually available (CONFIRMADO in the Lovable panel, Cloud → Database → Backups)

- Daily backup at ~04:58 UTC, **14 backups listed** (27 Nov → 10 Dec 2026).
- Restore is **in place only** (same project), irreversible, all later writes lost, database down a few
  minutes; **no restore to a new project, no point-in-time recovery** (Lovable docs).
- Backups cover the database (auth users included); **Storage files are not included**.
- Full export: compressed PostgreSQL archive (Database → Manage → Settings → Export data), ≤ 500 GB,
  once per 24 h, contains password hashes → treat as secret material.
  No paid add-on (PITR) was considered.

## Objectives (realistic for the current plan)

| Scenario                                 | RPO                                                                                          | RTO                                 |
| ---------------------------------------- | -------------------------------------------------------------------------------------------- | ----------------------------------- |
| Accidental data change/deletion in DB    | ≤ 24 h (daily snapshot) — or 0 for the affected rows if repaired by SQL from a weekly export | 1–2 h (decide + restore + validate) |
| Total DB loss / corruption               | ≤ 24 h                                                                                       | 2–4 h                               |
| Storage object loss (demos)              | not recoverable by the platform; player re-upload                                            | per player                          |
| Derived data (RAW / CANONICAL / metrics) | 0 if demos exist (reprocess)                                                                 | hours (parser throughput)           |
| Bad deploy (app)                         | 0                                                                                            | 15 min (re-publish previous commit) |
| Worker down / bad worker deploy          | 0 (jobs wait in the queue)                                                                   | 15–30 min (Railway rollback)        |

## Restore test

A restore into an isolated environment is **not possible on this plan** (restores go only to the same
project) and restoring over production to test is forbidden. Largest safe test done:

1. Backups exist, are daily and recent (panel listing above).
2. Schema is recoverable from Git: the security harness rebuilds the security-relevant schema from
   the repository migrations on a disposable PostgreSQL 16 and runs 186 pgTAP assertions (CI + local).
3. Migration ledger consistency: 269 registered versions; every security migration of 2026-12-10/11
   exists in the repository with the same name.
   PENDENTE (owner, free): one full export per month downloaded to an encrypted location the owner
   controls, and a yearly `pg_restore` drill into a throw-away local PostgreSQL 16 (procedure in the runbook).

## Runbook

`docs/security/CS2_PRO_DISASTER_RECOVERY_RUNBOOK.md` — 12 scenarios with detection, containment,
diagnosis, recovery, validation and return to operation.

## Residual risks

- 14-day window and 24 h RPO (plan limit). Mitigation: monthly owner export.
- Storage has no platform backup; 17 GB of demos would be lost with the bucket. Mitigation: demos are
  re-uploadable; derived data is in the DB; optional owner copy of `demos` before risky operations.
- A restore reverts auth data too (sign-ups and password changes after the snapshot are undone).
