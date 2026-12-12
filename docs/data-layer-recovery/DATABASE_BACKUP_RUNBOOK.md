# Database backup runbook (Lovable Cloud PostgreSQL)

## The three layers

| Layer | Mechanism | Who | Status |
| --- | --- | --- | --- |
| L1: platform daily backup | Lovable takes one backup per day and keeps about 14 days. Restore **replaces production** with a daily point. | Lovable / owner | DOCUMENTED ONLY. Enabled state, retention and last backup are visible only in the panel (A2). |
| L2: independent logical export | Lovable **Export data**: a `pg_restore` archive with the full database, including auth accounts and password hashes. At most one per 24 h. Saved into the project's Storage and emailed. | Owner | **Not executed** (A2: it writes into production Storage and contains personal data) |
| L3: schema from code | `supabase/migrations` rebuilds the structure in an empty database | anyone | Measured: **not exact**, see §4 |

Only L2 gives a copy that survives the loss of the Lovable project. L1 lives inside it. L3 has no data.

## 1. Monthly independent export (owner, step by step)

1. **Open the backups page.** Lovable → open the project → **More → Database → Manage → Backups**. Note three things:
   - backups enabled (yes/no);
   - number of restore points;
   - date and time of the latest one (UTC).

   Record them in `OWNER_ACTIONS.md` A2. This proves L1 is live.
2. **Take a read-only inventory.** In **Manage → SQL**, paste the output of:

   ```bash
   python3 tools/data-layer-recovery/dlr.py compose summary
   ```

   Run it, copy the result to `source-summary.json`. Then do the same with `compose objects` → `source-objects.json` and `compose rowcounts` → `source-rowcounts.json`. All three are `SELECT`-only.

   Run all three **just before** the export, so the inventory and the archive describe the same moment. The objects query returns one JSON value of about 3,000 short entries.
3. **Start the export.** **Manage → Settings → Export project data → Export data → Start export.** Wait for the e-mail.
4. **Download.** Download the archive from **More → Storage**, to the encrypted workstation only. Do not open it in any online tool. Do not send it to Claude, ChatGPT, GitHub or e-mail.
5. **Write the manifest**, locally:

   ```bash
   python3 tools/data-layer-recovery/dlr.py ingest --summary source-summary.json --objects source-objects.json \
     --rowcounts source-rowcounts.json --label prod-YYYYMMDD --out prod-YYYYMMDD.inventory.json
   python3 tools/data-layer-recovery/dlr.py archive-manifest --archive <export file> \
     --source-inventory prod-YYYYMMDD.inventory.json --label prod-YYYYMMDD --out prod-YYYYMMDD.manifest.json
   ```

   The manifest holds size, SHA-256, the table of contents summary and the inventory link. It contains no data.
6. **Encrypt and store** in two places the owner controls (§5).
7. **Remove the copy from Lovable Storage.** Once both copies are verified, delete the export object from Lovable Storage through the panel, so the production project does not keep a full copy of itself.
8. **Restore drill.** Follow `DATABASE_RESTORE_RUNBOOK.md` with this archive, at least once per quarter.

**Only non-personal results are shared:** the restore report and the compare report. They hold counts and hashes, no rows.

## 2. What the archive contains and does not contain

**Proven** with the same tooling on a lab archive built from the migrations (`RESTORE_VALIDATION_REPORT.md`). **Documented** for Lovable's export.

| Item | In a `pg_dump` archive? | Consequence |
| --- | --- | --- |
| `public`, `private`, `storage` schema and rows | yes | — |
| Auth users and password hashes | yes (documented) | Highly sensitive: encrypt |
| `pgmq.q_demo_parse` / `a_demo_parse` rows | yes, in production's layout (these are ordinary tables) | — |
| `pgmq.meta` registration of `demo_parse` | **no** (extension member) | Repaired by `dlr.py pgmq-repair` |
| Position of `pgmq.q_demo_parse_msg_id_seq` | **no** (extension member) | Repaired by `pgmq-repair` (restarts above every used id) |
| `cron.job` definitions | yes (pg_cron config table) | **Never restored** by the tool, see `DATABASE_RESTORE_RUNBOOK.md` §3 |
| Database-level settings (`ALTER DATABASE … SET`) | **no** | Reapply. Production keys: `app.settings.jwt_exp`, `idle_in_transaction_session_timeout`. |
| Role settings, e.g. `authenticator` → `pgrst.db_pre_request = public.pgrst_check_request` | **no** (roles are global) | **Security**: reapply, or the session check of Security Hardening 1.0 is silently off |
| Vault secrets | rows yes, but encrypted with the source project's key | Not usable: secrets are re-created by the owner |
| Storage files | no | `STORAGE_*` runbooks |

## 3. Frequency and retention (proposal; the owner decides)

| Layer | Frequency | Keep |
| --- | --- | --- |
| L1 | daily (platform) | about 14 days (platform) |
| L2 | monthly, plus before any risky migration or project move | 3 monthly + 1 per quarter for a year; delete older copies (they contain personal data) |
| Restore drill | quarterly, and after a major migration batch | the report only |

## 4. Schema from code (L3): measured, not exact

A database built only from `supabase/migrations` was compared object by object with production (read-only), using the same normalisation.

**Equal:**
- all 144 public tables (columns, defaults, RLS flags);
- all 412 public indexes;
- all 236 public policies;
- all 83 public triggers;
- sequences, types, the view;
- the PGMQ queue tables;
- every demo-pipeline function: claim, enqueue, dispatch, heartbeat, fail, finalize, abandon, close, stale sweep, retry, `persist_canonical_observation`.

**Different:**
- 36 of 318 public functions have a different body, for example `evaluate_demo_deletion_gate`, `verify_pipeline_cron_secret`, `second_factor_*`, `notification_*`, `team_*`;
- 1 constraint (`coach_preferences_preferred_name_check`);
- grants: production grants `sandbox_exec` (a Lovable platform role) on tables; equal once that role is ignored;
- `storage` objects (platform storage-api version).

**Conclusion.** The repository cannot rebuild production exactly. Only an export restores it. L3 is a fallback for structure, not a backup.

## 5. Protecting the export (design; the owner chooses where)

- **Encryption.** Client-side, before the file leaves the workstation: `age` with an owner key, or `gpg --symmetric` with a passphrase kept in a password manager.
- **Two copies.**
  1. An owner-controlled encrypted disk.
  2. A private bucket the owner controls, with object versioning. The `STORAGE_RETENTION_POLICY.md` price list applies. The 179 MB database compresses to well under that.
- **Integrity.** Keep the SHA-256 in the manifest. `dlr.py verify-archive` re-checks size, SHA-256 and table of contents before any restore.
- **Access.** Only the owner. Never GitHub, never a public artifact, never a chat.
- **Deletion.** Delete expired copies. A deleted user's data remains in older exports until those expire; state this in the privacy policy if not already stated.
