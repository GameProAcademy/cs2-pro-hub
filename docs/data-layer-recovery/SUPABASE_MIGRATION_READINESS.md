# Supabase Migration Readiness 1.0

Goal: be **prepared** to move the CS2 PRO data layer from Lovable Cloud to a Supabase project the owner owns. Nothing has been migrated. No project has been created, and no cost has been accepted.

## Evidence labels

Every statement carries one of these labels:

- **[documented]**: an official page, with the date it was read.
- **[code]**: `origin/main` `59f39839`.
- **[prod]**: a READ ONLY query, 2026-12-12.
- **[tested]**: CI on synthetic data.
- **[estimated]**: arithmetic from the above.
- **[missing]**: no evidence yet.
- **[validated in production]**: nothing is in this state yet.

## 1. Architecture: today and target

```
TODAY                                              TARGET (same shape, owned backend)
Browser ──► gamepro.network (TanStack Start,       Browser ──► gamepro.network (same app, new env)
            nitro, Cloudflare Workers via Lovable)              │
   │  supabase-js (Auth, PostgREST RPC, Storage/TUS)            │  supabase-js → <ref>.supabase.co (sa-east-1)
   ▼                                                            ▼
Lovable Cloud (Supabase-managed, PG 17.6)          Supabase Pro project (PG 17, sa-east-1)
  Auth · PostgREST · Storage · pgmq · pg_cron        Auth · PostgREST · Storage · pgmq · pg_cron
  pg_net → https://gamepro.network/api/public/*      pg_net → same URLs (secret re-created)
   ▲                                                            ▲
Railway worker (sfo) ──HTTPS──► app bridge          Railway worker (unchanged; no DB credential)
  /api/public/pipeline-worker  (never the DB)          parser → metrics via the same bridge
```

- The worker never connects to the database [code, prod variables by name]. Moving the database therefore needs **no Railway change**, as long as `gamepro.network` keeps serving the bridge.
- The chain PostgreSQL/Auth/Storage → PGMQ `demo_parse` + `demo_jobs` → Railway worker → parser → metrics → app stays the same. Only the backend endpoint and keys change.

## 2. Hosting options compared (prices read 2026-12-11/12)

| Option | What it gives | Monthly price | Fit for this app |
| --- | --- | --- | --- |
| **Supabase Free** | dev only | US$0 [documented]. Free-tier quotas were not captured on 2026-12-12 [missing] | Synthetic staging only. Production Storage (19.3 GB) would not fit a free tier [estimated] |
| **Supabase Pro** | Same stack as Lovable Cloud: Auth, PostgREST, Storage + TUS, pgmq, pg_cron, pg_net, Vault | from US$25. Includes US$10 compute credit (one Micro), 8 GB disk, 100 GB files, 250 GB egress, 100k MAU, 7-day daily backups. PITR US$100/month per 7 days [documented supabase.com/pricing, read 2026-12-11] | **Recommended.** Lowest change |
| Supabase Team | Pro + 14-day backups, 28-day logs, compliance | from US$599 [documented] | Not justified at <50 users |
| Supabase compute add-ons | Micro US$10 (1 GB), Small US$15 (2 GB), Medium US$60 (4 GB), Large US$110 (2 dedicated vCPU, 8 GB) [documented] | — | Micro is enough today (DB 0.19 GB) [estimated] |
| Neon | Postgres + its own "Managed Better Auth", object storage, functions | Launch: US$0.106/CU-h, storage US$0.35/GB-month, egress 500 GB then US$0.09/GB [documented neon.com/pricing, updated 2026-12-08] | Auth is **not** Supabase Auth, so password hashes, `auth.*`, RLS on `auth.uid()` and supabase-js Auth calls would have to be rewritten. sa-east-1 availability not shown on the page [missing] |
| Railway PostgreSQL | Plain Postgres in a container | CPU US$20/vCPU-month, RAM US$10/GB-month, volume US$0.15/GB-month, egress US$0.05/GB [documented docs.railway.com, read 2026-12-12] | No Auth, PostgREST or Storage. **No South-America region** (US West, US East, EU West, SE Asia) [documented] |
| AWS RDS PostgreSQL sa-east-1 | Managed Postgres only | db.t4g.micro ≈ US$0.034/h ≈ US$25/month on-demand single-AZ [documented third-party aggregators sparecores.com, bytebase.com; not the AWS page]. Storage not captured [missing] | Same rewrite cost as Railway (Auth/API/Storage to rebuild) |

The 130 RPCs, Auth methods, Storage/TUS, pgmq, pg_cron and pg_net in use [code, prod] are all native to Supabase. Every non-Supabase option means re-platforming Auth, the REST/RPC layer and Storage, which is **months of work and a new security surface**. Supabase Pro is the only option where the migration is a data move rather than a rewrite.

## 3. Region

- **sa-east-1 (São Paulo)** is the primary candidate: the users are in Brazil [owner statement in the mission]. App → database latency then stays inside the region.
  - The app runs on Cloudflare Workers, at the edge near the user [code: `.env.example` mentions the Workers runtime].
  - Whether Lovable's hosting pins the app's server-side code to one location is [missing].
- **Lovable Cloud region today:** [missing]. Lovable offers only "Americas, Europe, Asia Pacific", and a project's region cannot be changed [documented docs.lovable.dev/features/cloud, 2026-12-12]. The owner can read the location in the panel.
- **Railway worker (sfo) → sa-east-1:** the worker talks only to the app bridge, so the database region does not change any worker connection.
  - The worker downloads `.dem` files (≈330 MB each on average: 18.2 GB / 55 objects [prod]) through the app or signed Storage URLs.
  - Railway has no South-American region. The nearest is US East (Virginia) [documented].
  - US-West→São Paulo and US-East→São Paulo round-trip times are [estimated], not measured. Stage M2 measures them from a Railway service and from Brazil before any decision.

## 4. Compatibility audit (code at `59f39839`, prod at 2026-12-12)

| Area | Fact | Impact on migration | Action / stage |
| --- | --- | --- | --- |
| Frontend SDK | `@supabase/supabase-js` ^2.112.4; env `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_PROJECT_ID` [code] | Values are compiled into the bundle, so the app must be rebuilt and redeployed | New env set; M4, cutover M6 |
| SSR | TanStack Start 1.168.60 + nitro; server routes under `src/routes/api/public/*` [code] | Server code uses the service-role key, so the key must be swapped at cutover | M6 |
| Auth methods | `signInWithPassword`, `signUp`, `signOut`, `getSession`, `getUser`, `updateUser`, `verifyOtp`, `resetPasswordForEmail`, `mfa.*` [code]. Identities: email only, 10 [prod]. MFA factors 0 [prod] | Password hashes travel in the export (`auth.users`), so users keep their passwords [documented: Lovable export includes auth; synthetic-tested in CI as row equality]. **Sessions end**: the new project has new JWT signing keys, so everyone signs in again [hypothesis, standard Supabase behaviour; verify in M5] | M5 rehearsal proves sign-in with a migrated test user |
| Auth config not in the database | Site URL, redirect allow-list, e-mail templates, SMTP, provider settings, hooks, rate limits [documented by Supabase architecture; listed by autopilot `AUTH_NOT_IN_EXPORT`] | Must be copied by hand from the Lovable panel to the new project | M4 checklist; owner |
| Auth e-mail | The app sends its own mail through Hostinger (`EMAIL_PROVIDER`, `HOSTINGER_MAIL_API_TOKEN`) [code]. `resetPasswordForEmail`/`verifyOtp` use **Supabase Auth's** mailer [code] | The new project needs custom SMTP (Supabase's built-in SMTP is for testing) [hypothesis; verify in M4] | M4 |
| Edge Functions | None (`supabase/functions` absent) [code] | Nothing to move | — |
| Webhooks / cron | 11 pg_cron jobs; pg_net calls `https://gamepro.network/api/public/{pipeline-cron, account-lifecycle-cron, marketing-sync-cron, team-retention-cron}` with a secret from `private.pipeline_scheduler_secret` / Vault [prod]. `LOVABLE_CRON_SECRET(_PREVIOUS)` on the app [code] | The tool never restores `cron.job` (by design). Jobs are recreated **disabled** in M4 and enabled at M6. Vault secrets are encrypted with a project key, so they will **not** decrypt in a new project [hypothesis; post-restore-check reports row presence only] and are re-set | M4/M6 |
| RLS / grants | 254 policies, 144 public tables [prod]. Grants to `sandbox_exec` (Lovable platform role) | Policies travel with the schema [tested: strict compare in CI]. `sandbox_exec` grants are dropped (role absent; classified as an expected restore error) [tested] | M5 |
| Role setting | `authenticator` → `pgrst.db_pre_request = public.pgrst_check_request` (migration `20261210120000`) [prod]. Not carried by exports | Reapply in the new project. Whether hosted Supabase lets `postgres` alter `authenticator` is [missing] | M2 test |
| Database settings | `app.settings.jwt_exp`, `idle_in_transaction_session_timeout` [prod] | Reapply | M4 |
| Storage | Buckets avatars, cs2-raw-evidence, demos, r5-forensic-staging, team-media. 14 policies. ≈19.28 GB [prod]. TUS via `tus-js-client` at `/storage/v1/upload/resumable`; `createSignedUploadUrl` [code] | The export carries **metadata only** (`storage.objects`). File bytes must be copied and hash-checked (`dlr.py storage-check`). Same TUS endpoint on hosted Supabase [documented Supabase Storage docs, not re-read today] | M5/M6 |
| PGMQ | pgmq 1.5.1. `pgmq.meta` and the `demo_parse` sequence are extension members [prod] | A logical restore loses registration and sequence position. `dlr.py pgmq-repair` fixes both [tested: lab + A2 CI]. Hosted pgmq version must be ≥ 1.5.1 [missing] | M2 check |
| Parser / metrics / jobs | Worker → bridge only. Pipeline and queue functions identical repo↔prod (M1 investigation) | No change | — |
| Secrets | App variable names: `DEMO_PIPELINE_BRIDGE_SECRET`, `PARSER_ATTESTATION_*`, `H3E91_EXPECTED_WORKER_BUILD_COMMIT`, `FACEIT_*`, `STEAM_*`, `TURNSTILE_*` [code] | Unchanged if the app host stays the same. Only the Supabase ones change | M6 |
| Domains / CORS / redirects | `APP_URL`, `PUBLIC_APP_URL`, `APP_ALLOWED_ORIGINS`; FACEIT/Steam callbacks on `gamepro.network` [code] | Unchanged if the domain keeps pointing at the app | — |
| Lovable hosting | Lovable Cloud cannot be switched to an external Supabase in place: "There is no automated way…" [documented supabase.com KB, 2026-12-12]. **Remove database deletes the database, backups, users and files** [documented docs.lovable.dev, 2026-12-12] | Hosting path is an **owner decision**: (a) a new Lovable project from the same GitHub repo connected to the owned Supabase, then move the domain; or (b) host the app outside Lovable. Never "Remove database" before M8 | M0 decision |
| Future SSO | Supabase offers SAML SSO on paid plans [hypothesis; price not captured] | Not needed now | — |

## 5. Auth plan

1. The export carries `auth.users` (with password hashes), `auth.identities`, sessions and factors.
   - The restore keeps them [tested on synthetic data].
   - The autopilot audits counts after the restore [tested LAB].
2. Copy the panel settings listed in `AUTH_NOT_IN_EXPORT` (owner, M4).
3. M5: create one **test** user in production first (owner), then prove sign-in on the rehearsal project with that user's own password. Never use a real user.
4. At cutover all sessions end. Announce a forced sign-in.

## 6. Storage plan

1. Migration size: ≈19.28 GB [prod], within the Pro 100 GB quota [documented].
2. Copy each object by path. The owner downloads them through the panel or a signed-URL script on their machine, then uploads to the owned project.
   - The automated part runs locally with service keys the owner keeps.
   - Claude never handles those keys.
3. Verify count, size and SHA-256 per object with `dlr.py storage-check`, which reports missing files, size and hash mismatches, and unreferenced files [tested on synthetic data].
4. Delta copy at cutover for objects created after the rehearsal.

## 7. Baseline strategy (uses the M1 investigation)

- The repository's 271 migrations do **not** reproduce production exactly.
  - Three functions differ in code that was never committed: `save_player_profile`, `apply_board_ops`, `verify_pipeline_cron_secret`.
  - Three ledger versions exist only in production.
- Re-applying the 11 unrecorded migrations would overwrite `verify_pipeline_cron_secret`.
- **Therefore the new project is built from the validated real state, not by replaying migrations:**
  1. A2 PASS: the export restores cleanly, and structure and counts equal the inventory.
  2. The data move restores the export itself, including `supabase_migrations.schema_migrations`, so the ledger arrives as it is in production [hypothesis: the ledger schema is in the export TOC; the autopilot manifest lists `tableDataBySchema` to confirm].
  3. Before M5, commit the three production function bodies to the repository as one new migration (a repo-only change in an isolated branch). The repo then equals production and future `db push` is safe.
  4. Optional: a single `baseline` schema file generated from the restored copy (`pg_dump --schema-only`) for fresh dev environments.

## 8. Costs: three scenarios (Supabase Pro, sa-east-1) [estimated from documented prices]

The pricing page shows no regional surcharge, but that is not confirmed [missing].

| Scenario | Assumptions | Monthly |
| --- | --- | --- |
| Initial (today) | DB 0.19 GB, files 19.3 GB, <50 MAU, Micro, egress < 250 GB | **US$25** (+US$100 with 7-day PITR) |
| Moderate | 500 demos kept ≈165 GB files; DB 2 GB; egress 400 GB; Small | 25 + (65×0.0213=1.4) + (150×0.09=13.5) + (15−10=5) ≈ **US$45** |
| High growth | 5,000 demos ≈1.65 TB files; DB 20 GB; egress 3 TB; Medium | 25 + 33 + (12×0.125=1.5) + 247.5 + 50 ≈ **US$357** (+100 PITR) |

Egress dominates at scale, because the worker downloads every `.dem`. The levers are the retention policy (`STORAGE_RETENTION_POLICY.md`) and keeping raw demos in an egress-free store such as Cloudflare R2 (US$0.015/GB-month, no egress fee [documented]). That is a later architecture decision, not part of this migration.

Current budget is R$0. **Every scenario above needs the owner's authorization.**

## 9. Security

- No production data, key or URL goes to GitHub, CI or reports.
- The new project's service-role key lives only on the app host and the owner's machine.
- Post-restore checks before any traffic:
  - no cron job enabled until M6;
  - Vault secret re-created;
  - `pre_request` set;
  - RLS strict-equal to production.
- PITR is recommended once real users depend on the owned project.

## 10. Readiness verdict

**PREPARED, with blockers.** Tooling, plan and validation exist. These blockers remain before execution:

- A2 PASS: owner export and second device.
- Owner decisions: paid project, region confirmation, hosting path.
- Three [missing] items to test in M2:
  - `authenticator` setting on hosted Supabase;
  - pgmq version;
  - measured latency.
