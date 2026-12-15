# Supabase Migration Plan: stages M0–M8

This document is a **plan, not an authorization.**

- Every stage that creates a paid resource, touches production, changes the app's connection, moves the domain, or deletes anything needs the owner's explicit written approval at that stage.
- Durations are estimates of working time, not calendar commitments.
- The Lovable Cloud backend stays intact and readable until M8. **"Remove database" is never used before M8**, because it deletes the database, backups, users and Storage files irreversibly [documented docs.lovable.dev, 2026-12-12].

| Stage | Goal | Depends on | Who | Duration | Approval needed | Rollback | Exit evidence |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **M0 Decisions** | Choose: Supabase Pro; region sa-east-1; hosting path (new Lovable project on the same repo, or self-hosted app); PITR yes/no; budget | Readiness doc | Owner | 1 h | **Yes**: cost, organization, region, configuration | n/a | Written decision in the PR/issue |
| **M1 Repo = production** | Commit the 3 production-only function bodies and align the ledger notes (M1 investigation), in an isolated branch | none | Claude (branch), owner (merge) | 2–4 h | Merge only | Revert the commit | CI green. `compare` of a fresh migration replay vs prod inventory shows only documented platform differences |
| **M2 Staging (synthetic)** | Free or Pro dev project, no production data. Apply the schema. Run the validation suite on synthetic fixtures. Test `authenticator` `pre_request`, pgmq version, pg_cron/pg_net. Measure latency from a temporary Railway service and from Brazil | M0, M1 | Claude with the Supabase connector (owner connects it) | 1 day | **Yes** if any cost | Delete the staging project (owner) | `SUPABASE_MIGRATION_VALIDATION.md` §3 filled with staging results |
| **M3 A2 PASS** | Real export verified, two copies, isolated restore, Auth/Storage audit, negatives, scan | Owner: export, second device, Docker | Owner runs `autopilot.py run`; Claude reads only shareable reports | 2–3 h | No (owner's own machine) | n/a (nothing changes) | `a2-autopilot-report-*.json` with `"a2": "PASS"` |
| **M4 Target project** | Create the Pro project in sa-east-1. Copy Auth panel settings, SMTP, buckets, DB settings, `pre_request`, Vault secret. Create cron jobs **disabled** | M0, M2, M3 | Owner (billing and secrets); Claude (checklists, SQL review) | 0.5–1 day | **Yes**: paid project | Delete project (owner) | Config checklist with every item ticked. No production traffic |
| **M5 Rehearsal** | Restore the real export into the target (private). Copy all Storage files with per-object hash. Run the full validation. Sign in with a dedicated test user. Run the app on a preview URL against the target. Time everything (RTO) | M3, M4 | Owner runs restore and copy locally; Claude validates the reports | 1 day | **Yes**: production data into the owned project | Drop and recreate the target database | Validation report all PASS. Measured window for M6 |
| **M6 Cutover** | Announce the window. Pause the pipeline cron and uploads (app maintenance flag). Final export → restore → Storage delta copy → validate → switch app env and domain → enable cron with the new secret → smoke tests (sign-in, upload, parse one demo end to end, metrics) | M5 PASS, maintenance window | Owner (deploy, domain, secrets); Claude (live checklist) | 2–4 h window | **Yes**: production change, deploy, cutover | Before the switch: abort, nothing changed. After the switch, within the window: point the app back to Lovable Cloud and re-enable its cron (writes made in between are reconciled from the target with the same tooling) | Smoke tests PASS. Reconciliation CONSISTENT |
| **M7 Hypercare** | 7–14 days: daily reconcile, error rates, queue health, cost meter. Lovable Cloud kept untouched as fallback | M6 | Owner + Claude | 7–14 days | No | Same as M6 rollback, with data reconciliation | Daily reports. Cost within scenario |
| **M8 Decommission** | Keep the final Lovable export (encrypted, 2 copies). Only then consider removing Lovable Cloud | M7 + 30 days | Owner | 1 h | **Yes**: irreversible deletion | none (irreversible) | Written approval. Archived export hash |

## Risks per stage

| Risk | Stage | Mitigation |
| --- | --- | --- |
| Sessions invalidated at cutover | M6 | Announce a forced sign-in. Passwords are preserved via hashes |
| Vault secret undecryptable in new project | M4 | Recreate the secret. `post-restore-check` shows presence, not usability |
| `pre_request` not settable by `postgres` on hosted Supabase | M2 | Test early. Fallback: per-request check in the RPCs (requires code change and review) |
| pgmq sequence collision after restore | M5/M6 | `dlr.py pgmq-repair` with the inventory's sequence [tested] |
| Storage copy incomplete | M5/M6 | `storage-check` per object hash. Delta copy |
| Writes between final export and switch | M6 | Maintenance flag. Cron paused. One export per 24 h limit [documented Lovable] is planned into the window |
| Cost overrun | M7 | Spend cap is on by default on Pro [documented]. Watch egress |
| Repo ≠ production functions | M1 | Commit the production bodies before anything else |
