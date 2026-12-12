# M1: migration ledger vs production schema (documentary investigation)

## How this was done

**Status:** investigation only. Nothing was changed, applied or re-applied.

**Production side.** Read-only catalog queries on 2026-12-12, the later ones inside `BEGIN TRANSACTION READ ONLY`. They returned:
- the version list of `supabase_migrations.schema_migrations`;
- object existence;
- `md5(prosrc)` and whitespace/comment-insensitive md5s of the 36 divergent functions;
- function attributes (volatility, `SECURITY DEFINER`, `search_path`).

No function body text was read for this investigation.

**Repository side.**
- `supabase/migrations` on `main` (279 files);
- **every historical revision** of every migration file that ever defined those functions (`git log -S`).

## 1. The 11 repository migrations missing from the ledger

| Version | File | Creates or changes | Present in production? |
| --- | --- | --- | --- |
| 20260913183000 | `native_pipeline_scheduler` | `private.pipeline_scheduler_secret`, `verify_pipeline_cron_secret`, INSERT of the secret row | yes (table + function); **the function body differs** (§3) |
| 20260919110000 | `g5_rf2_canonical_integrity` | `finish_demo_job_processed`, `reserve_demo_upload`; drops/adds a `match_rounds` check | yes, identical bodies |
| 20260922073800 | `seed_canonical_mapping_release_c56` | 1-line seed | not checked (data, out of scope) |
| 20260926070000 | `reconcile_raw_evidence_schema` | `raw_evidence_*` indexes and policies | yes |
| 20261005090000 | `r58_2_live_deployment_pin_reconciliation` | provenance data/constraints | not checked (no new function) |
| 20261006120000 | `r5_8_6_attestation_idempotency_scope` | attestation scope | not checked (no new function) |
| 20261011120000 | `demo_parse_recovery_protocol` | `demo_job_dispatch_closures`, `abandon_`/`close_demo_parse_dispatch`, new `claim`/`dispatch`/`recover_stale` | yes, **identical** bodies; `demo_jobs.delivery_count` present |
| 20261011130000 | `canonical_participant_confidence_null` | `persist_canonical_observation` | yes, identical |
| 20261011140000 | `dispatch_closures_read_only_for_service_role` | grants | not checked individually (grants equal after normalisation) |
| 20261014200000 | `g6_r4_identity_retention_hold` | retention hold | not checked (no new function) |
| 20261125193500 | `r5_8_32_repin_runtime_release` | runtime release pin | not checked (no new function) |

**Production also holds 3 ledger versions with no repository file:**
- 20260905180743
- 20260923011134
- 20260923011214

Each holds one statement and is named by a UUID, which is the pattern of changes applied through Lovable.

**Conclusion.** The changes were applied under other version stamps. The ledger cannot be used to decide what is deployed.

## 2. Divergent public functions: 36 of 318

| Class | Count | Functions | Functional? |
| --- | --- | --- | --- |
| Same code; only comments and/or whitespace differ | **32** | `account_deletion_prepare`, `account_lifecycle_on_status`, `admin_decide_team_request`, `admin_set_team_state`, `clear_team_media`, `create_team_review`, `decide_team_application`, `invite_to_team_by_public_id`, `link_team_board`, `marketing_*` (3), `new_player_public_id`, `notification_*` (7), `persist_team_member_projection`, `pgrst_check_request`, `rename_team`, `second_factor_issue`, `second_factor_verify`, `team_assistant_*` (2), `team_change_dispatch`, `team_detect_match`, `team_join_from_invite`, `team_retention_run`, `terms_acceptance_from_signup`, `upsert_my_lft_profile` | No. Their latest repository versions are all in the ledger. **Hypothesis (not proven):** the deployment path strips SQL comments from function bodies. |
| Body byte-identical; attributes differ | **1** | `evaluate_demo_deletion_gate` (production: `STABLE`, `SECURITY DEFINER`, `search_path=""`) | Possibly (volatility). Not a code change. |
| **Real code difference** | **3** | `apply_board_ops` (production 3,434 chars vs repository 3,490), **`save_player_profile`** (3,981 vs 2,579), **`verify_pipeline_cron_secret`** (116 vs 168) | **Yes.** No revision of any migration file in Git history matches production. |

**Pipeline-critical functions are identical:**
- claim, enqueue, dispatch, heartbeat, fail, finalize, abandon, close, stale sweep, retry;
- `persist_canonical_observation`, `finish_demo_job_processed`, `reserve_demo_upload`.

The exception is the **cron authentication function `verify_pipeline_cron_secret`**. The `cs2-demo-pipeline` cron job (every minute) depends on it.

**Other differences, all accounted for:**
- **1 constraint** (`coach_preferences_preferred_name_check`): definition text differs.
- **Table grants:** only by Lovable's `sandbox_exec` role (platform).
- **`storage` objects:** platform storage-api version.

## 3. Origin

**Proven.** Production code for 3 functions was never committed in any revision of `supabase/migrations`. The repository is therefore not the complete source of truth for production.

**Hypothesis.** It was changed through Lovable, either by the agent or as a SQL change recorded under a UUID-named version. Confirming this needs Lovable's change history (owner) or the function text (not read here, see §5).

## 4. Risk of a future migration overwriting behaviour

1. **Re-applying the 11 unrecorded versions.** A tool that pushes "pending" migrations by version, such as `supabase db push`, would treat all 11 as pending and run them again.
   - `20260913183000` would replace the production `verify_pipeline_cron_secret` with the repository version, a different implementation. It would also run its `INSERT INTO private.pipeline_scheduler_secret`. **Risk: the every-minute pipeline cron authentication changes behaviour.**
   - Several of the others contain DML, top-level or inside function bodies; this was not distinguished. Re-running them is not proven harmless.
   - None of their functions is redefined by a later migration, so no *newer* function would be downgraded. The other functions they define are already identical in production.
2. **A future migration that `CREATE OR REPLACE`s `save_player_profile`, `apply_board_ops` or `verify_pipeline_cron_secret` from the repository text** would silently drop production behaviour that exists only in production.
3. **A restore of an export** carries production's real code. Risks 1 and 2 concern migrations, not restores.

## 5. Recommendations (not executed; they need owner decisions)

| # | Action | Who |
| --- | --- | --- |
| M1-a | Never run `supabase db push` or re-apply the 11 versions against production | owner / all contributors |
| M1-b | Capture the production text of `save_player_profile`, `apply_board_ops` and `verify_pipeline_cron_secret` into a new, reviewed migration, so Git matches production. This needs reading those 3 bodies. The cron function may embed a literal, so its text must be reviewed privately by the owner before anything is committed. | owner authorization, separate mission |
| M1-c | Record the 11 versions in the ledger, or document them as "applied under another stamp", in a reviewed migration-maintenance mission | owner authorization |
| M1-d | Ask Lovable support or check the project history for the 3 UUID-named versions | owner |
