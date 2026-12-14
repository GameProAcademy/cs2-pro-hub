# H.3-E release identity: traceability and a blocking divergence

Observed 2026-10-12, `main` = `fb044b37`. Nothing in Railway, the managed
database, Lovable or any secret was changed. Database reads were `SELECT`
statements on catalog and history tables.

**Status (2026-10-12, 19:10 -03).** Nothing below was applied to the managed
database, Railway or Lovable.

- D1 (managed recorder is authoritative): `20261012200000_r5_8_7_…` versions
  it (section 10).
- D3, option (a) since 18:37 -03 (it replaced option (b) of 18:05): remove
  deployment-scoped provenance uniqueness from repository builds, finishing
  R5.8.6. `20261012210000_r5_8_8_…` drops
  `parser_runtime_provenance_deployment_identity_idx` only when it has its
  original definition, is a no-op when it is absent (the managed database),
  and fails closed otherwise (section 11).
- D2: prepared only (section 8).
- Tests: probe 16/16 on a disposable database built from all 158 repository
  migrations; see section 11 and the PR for CI.

Source tags: **[api]** Railway / GitHub API or logs, **[db]** read-only query
on the managed database, **[repo]** repository inspection, **[disposable]**
PostgreSQL built from repository migrations, **[inferred]**, **[unverified]**.

## 1. Five identities that the old pins conflate

| Identity                 | What it is                                                                      | Value today                                       | Source of truth                                                                     | Evidence                                                                                                                              |
| ------------------------ | ------------------------------------------------------------------------------- | ------------------------------------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Build commit             | commit the running image was compiled from                                      | `10815fb44e165963adfaf07f71c474ca628f4b7f`        | `BUILD_INFO.json` inside the image (written from `RAILWAY_GIT_COMMIT_SHA` at build) | build log of deployment `3ad4b1fe`; `/version` `build.commit`, `embedded: true`; H.3-E gate run 38306322120 `runtime: PASS` **[api]** |
| Semantic revision        | revision label the worker declares for its parser semantics (`PARSER_REVISION`) | `git:5703b1d88f21ee57fdd1d83722edf30e0f0c6f76`    | Railway variable `PARSER_REVISION` (set by hand)                                    | `/version` `revision` and `semantic_revision` **[api]**                                                                               |
| Active deployment        | Railway deployment serving traffic                                              | `3ad4b1fe-9b9e-4fec-b79a-4215d27aab29`, `SUCCESS` | Railway                                                                             | deployments list; gate run 38306322120 **[api]**                                                                                      |
| Deployment source branch | branch Railway builds                                                           | `main`                                            | Railway service source                                                              | service config **[api]**                                                                                                              |
| Critical file hashes     | Git blob SHA-1 of five worker files                                             | see section 2                                     | the build commit's tree                                                             | `git rev-parse 10815fb4:<path>` **[repo]**                                                                                            |

**The semantic label does not describe the running code.** `5703b1d` and
`10815fb4` differ in 17 worker files, including `parser.py`
(`9d21670e…` against `981f6261…`) **[repo]**. `parser.py` is identical between
`2c5cded` (A9.1 real-demo parity, run 38112341484) and `10815fb4` **[repo]**,
so the parser semantics validated by A9.1 are those of the image, not those of
`5703b1d`. Moving the semantic pin to `git:10815fb4…` is the truthful value,
and it needs the Railway variable `PARSER_REVISION` changed by hand; keeping
`5703b1d` would encode a known-false claim. **Owner decision D2.**

## 2. Traceability matrix

Old pins: deployment `1b5778de-3eaf-46f1-9ea5-cba381d95313` (Railway status
now `REMOVED` **[api]**), source commit `91aeee853200d0f461d0d36af1781d7fdfa40941`,
branch `infra/cs2-parser-worker-v8`, semantic and build revision
`git:5703b1d88f21ee57fdd1d83722edf30e0f0c6f76`.

Proposed values are those the evidence in section 1 supports. They are not
applied anywhere.

### 2.1 Repository

| Location                                                                                     | Pin                                                                                                       | Current                                          | Proposed                                                                                                                                        | Tests that would cover the change                                                              |
| -------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `scripts/parser_runtime_attestation.py:19-22`                                                | branch / commit / deployment / source commit                                                              | `infra/…v8` / `5703b1d` / `1b5778de` / `91aeee8` | `main` / build `10815fb4` + semantic per D2 / `3ad4b1fe` / `10815fb4`                                                                           | `scripts/tests/test_parser_runtime_attestation.py` (binding, removed deployment, wrong branch) |
| `scripts/parser_runtime_attestation.py:26-32`                                                | critical hashes                                                                                           | blobs of `91aeee8` (`worker.py` `50a53b60…`)     | blobs of `10815fb4`: `parser.py 981f6261…`, `adapter.py 34ce0f19…`, `worker.py ecaac396…`, `raw_evidence.py 46df350b…`, `settings.py dc76db86…` | hash-mismatch negative tests                                                                   |
| `scripts/r5_8_3_release_preflight.py:38-42`                                                  | `EXPECTED_IDENTITY` uses one commit for revision, semantic and build                                      | `git:5703b1d` ×3                                 | build and semantic as separate fields                                                                                                           | R5.8.3 tests: divergent identity, unavailable runtime                                          |
| `scripts/r5_8_4_gate_reconciliation.py:109-113`                                              | deployment / source / branch                                                                              | old pins                                         | new pins                                                                                                                                        | `scripts/tests/test_r5_8_4_gate_reconciliation.py`                                             |
| `scripts/h3e91_live_preflight.py:27-30`                                                      | deployment / branch / source / revision                                                                   | old pins                                         | new pins                                                                                                                                        | `scripts/tests/test_h3e91_live_preflight.py:58-59` (currently asserts the old values)          |
| `.github/workflows/parser-runtime-attestation.yml:32-34`                                     | fetches `infra/…v8`, ancestry of `5703b1d`                                                                | old                                              | ancestry of the build commit on `main`                                                                                                          | changes the workflow blob → every registry below                                               |
| `.github/workflows/r5-8-3-read-only-preflight.yml:24`                                        | fetches `infra/…v8`                                                                                       | old                                              | not needed                                                                                                                                      | workflow lint                                                                                  |
| `scripts/approved_attestation_workflow.json`, `src/lib/parserAttestationWorkflowRegistry.ts` | workflow blob                                                                                             | `3070d8ba…`                                      | new blob of the edited workflow                                                                                                                 | registry tests                                                                                 |
| `src/lib/parserAttestation.ts:9-12, 44-48, 177-217`                                          | expected binding, critical hashes, `semantic_revision` and `build_revision` both compared to one `commit` | old                                              | separate build and semantic fields; new hashes                                                                                                  | `src/lib/__tests__/parserAttestation.test.ts`, OIDC tests                                      |
| `src/routes/api/public/parser-attestation-runtime.ts:10`                                     | `workerCriticalHash`                                                                                      | `50a53b60…`                                      | `ecaac396…`                                                                                                                                     | route registration test                                                                        |
| `src/lib/pipeline/parser/adapter.ts:55-56`                                                   | production fallback for expected revision and build revision                                              | `git:5703b1d` ×2                                 | build `git:10815fb4`; revision per D2                                                                                                           | `gate1e1.test.ts`, `quality271.test.ts`, `hotPayload.contract.test.ts`                         |
| `src/lib/client-parser/realDemExecutionReadiness.ts:145`                                     | `parserBuildIdentity`                                                                                     | `demoparser2:0.42.0:git:5703b1d`                 | per D2                                                                                                                                          | `realDemExecutionReadiness.test.ts`                                                            |

### 2.2 Managed database (functions; all `SECURITY DEFINER`, `search_path=""`) [db]

| Function                                                                         | Pins inside                                                                            | `md5(prosrc)` Live                 | `md5(prosrc)` from repository migrations [disposable]                                                                    |
| -------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `record_parser_runtime_attestation(text,jsonb,text,text,jsonb,timestamptz,text)` | branch, commit, deployment, semantic, build, source commit, workflow blob, five hashes | `fe3250af2b461f03f459adf36b43ec21` | **`5ea1ffff4fc874ca50f0081b9c9a5e71`** (all files) / `aa4440ef5a3aac350ed292d8ca1d19ee` (only versions recorded in Live) |
| `assert_verified_parser_provenance(uuid)`                                        | branch, semantic, deployment, workflow blob                                            | `e00209501284eed35cb6fb710bca4390` | same                                                                                                                     |
| `h3e91_live_database_evidence()`                                                 | deployment, workflow blob                                                              | `c25adbc38cadd28cbe7958033d938be0` | same                                                                                                                     |
| `enforce_approved_attestation_workflow()`                                        | workflow blob                                                                          | `8a10c243e91f8f0a6db41279cf643830` | same                                                                                                                     |
| `r5_real_dem_execution_gate(uuid)`                                               | semantic revision                                                                      | `fce981a936d9bb7a8a860558a4d3a616` | same                                                                                                                     |

### 2.3 Configuration outside the repository

| Where                     | Variable                                                                                                     | Value                                                         | Note                     |
| ------------------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------- | ------------------------ |
| Railway `cs2-demo-parser` | `PARSER_REVISION`                                                                                            | `git:5703b1d…` (as reported by `/version`) **[api]**          | changes only by hand; D2 |
| Railway `cs2-demo-parser` | `PARSER_BUILD_REVISION`                                                                                      | `git:10815fb4…` (`declared_revision_matches: true`) **[api]** | consistent               |
| Lovable app (server)      | `H3E91_EXPECTED_WORKER_BUILD_COMMIT`, `DEMO_PARSER_EXPECTED_REVISION`, `DEMO_PARSER_EXPECTED_BUILD_REVISION` | **[unverified]**                                              | not readable from here   |

## 3. The divergence that stops the migration

`record_parser_runtime_attestation` differs between the managed database and
any database built from the repository's migrations.

- Located by comparing `md5` of 250-character chunks: only chunks 25–26 differ
  **[db]** **[disposable]**.
- The difference is one value, the expected blob of `services/cs2-demo-parser/worker.py`:
  - Live: `50a53b607d26f00b4de05c5e8998611959e27bd1` (the blob at `91aeee8`) **[db]**;
  - repository migrations: `dfc2e67fcb3644be91108079f9096947c16119b3` (the blob at `5703b1d`), last set by `20260923093242_b5dfb9fd-….sql` **[repo]**.
- No migration file in the repository contains `50a53b60…` **[repo]**, and no
  statement recorded in `supabase_migrations.schema_migrations` contains it
  **[db]**. The Live function was changed outside the migration history.
- The application side moved to `50a53b60…` in commit `a9a2e9ea`
  (2026-10-05 21:42 -03, "reconcile deployed worker critical hash",
  `src/lib/parserAttestation.ts` only) **[repo]**. The database change most
  likely happened at the same time **[inferred]**.
- The rest of the function agrees with the repository once the unrecorded
  `20261006120000` (`ON CONFLICT (attestation_digest)`) is included, which the
  Live function already contains **[db]** — the known pattern of migrations
  applied without a history row.

Consequence: a re-pin migration written against the repository's definition
would fail its own pre-condition on Live (or, without one, silently overwrite
an out-of-band change); one written against Live would encode a definition
the repository cannot reproduce. Either is a production decision.

## 4. Decisions (D1 and D2 taken 2026-10-12 17:59 -03)

- **D1. Which recorder is authoritative.** Decided: Live. Recommended: Live (`50a53b60…`),
  because the application has required that value since `a9a2e9ea`. Then the
  first migration is a repository-only reconciliation that reproduces the Live
  body exactly, guarded on Live by `md5(prosrc) = fe3250af…` so it is a no-op
  there and fails closed on any other definition.
- **D2. Semantic revision.** Decided: prepare, do not change Railway yet (section 8). Recommended: `git:10815fb44e165963adfaf07f71c474ca628f4b7f`
  for both semantic and build, which requires setting Railway `PARSER_REVISION`
  to that value by hand. The alternative keeps `git:5703b1d…`, which section 1
  shows does not describe the running parser.

## 5. Original plan (superseded by sections 9 and 10)

1. Repository-only reconciliation migration for the recorder (D1), guarded by the Live hash.
2. Re-pin migration: the same guarded `pg_get_functiondef` + `replace` +
   post-condition pattern as `20261005231726`, over the five functions above;
   separate semantic and build values in the recorder; new hashes; new workflow
   blob. No table data touched; `EXECUTE` grants unchanged; the 17- and
   18-argument ledger writers untouched (`md5` `7032fe9f…` / `fa0c32b7…`
   asserted before and after).
3. Coordinated code changes from section 2.1, with build and semantic revision
   as separate fields.
4. Negative tests: divergent identity, removed deployment (`1b5778de` status
   `REMOVED`), wrong critical hash, runtime source unavailable, workflow blob
   mismatch.
5. Disposable PostgreSQL runs: the migration on a database built from
   repository migrations plus D1, re-run refusal, rollback restoring the prior
   `md5` values.
6. Rollout, in order: Railway `PARSER_REVISION` (manual, D2); Lovable server
   variables (manual); migrations through the authorized single-request
   procedure; app publication (manual, Lovable); then the H.3-E gate must report
   PASS before any attestation is dispatched.

## 6. Second divergence: a unique index the managed database does not have

Found while comparing every dependency of `record_parser_runtime_attestation`
between the managed database **[db]** and a database built from all repository
migrations **[disposable]**.

| Object                              | Managed database                                               | Repository build                                                                                                                                                                                                         |
| ----------------------------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `parser_runtime_provenance` indexes | `…_attestation_digest_key (attestation_digest)`, `…_pkey (id)` | the same two **plus** `parser_runtime_provenance_deployment_identity_idx` UNIQUE `(railway_project_id, railway_service_id, railway_environment_id, deployment_id, deployment_commit, semantic_revision, build_revision)` |

Evidence:

- `20260921080334_7925a88b-….sql:52` creates that index with `CREATE UNIQUE INDEX` **[repo]**. The managed database recorded that version **[db]**.
- `20261006120000_r5_8_6_attestation_idempotency_scope.sql` intends to remove the deployment-scoped uniqueness ("different attestations may prove the same frozen deployment"), but it only drops a **constraint** with those columns. The uniqueness is an **index**, so on a repository build nothing is dropped **[repo]** **[disposable]**.
- That version is not recorded in the managed database, yet its effects are there (`…_attestation_digest_key`, `ON CONFLICT (attestation_digest)` in the recorder) and the index is gone **[db]**. No recorded statement drops the index **[db]**. It was removed outside the migration history **[inferred]**.

Effect: on a repository build, a second attestation for the same deployment
identity fails in the recorder's `INSERT` with a unique violation that
`ON CONFLICT (attestation_digest)` does not catch. On the managed database it
is accepted, which is what R5.8.6 says it wants. The two databases behave
differently for the very function D1 reconciles.

Everything else compared equal: the five other pin-bearing functions; for the
recorder the signature, result type, language, owner `postgres`,
`SECURITY DEFINER`, `search_path=""`, volatility, strictness, parallel safety,
`EXECUTE` for `postgres` and `service_role` only, and the comment;
`parser_attestation_nonces` and `parser_runtime_provenance` columns, constraints,
triggers and trigger functions (`md5` `622bbb2b…`, `8a10c243…`, `21baae34…`);
table ACLs apart from `MAINTAIN` (`m`), which exists only on PostgreSQL 17.

Needed from the owner (D3): whether the D1 reconciliation should also bring
repository builds in line with the managed database by dropping
`parser_runtime_provenance_deployment_identity_idx` when present (a no-op on
the managed database, a real change on every fresh build), or whether the index
should stay and the managed database is the one to be reviewed.

## 7. Reference definition of the Live recorder

`docs/reference/record_parser_runtime_attestation.live-2026-10-12.sql`.

- It is the repository build's `pg_get_functiondef` with exactly one
  substitution: the `worker.py` blob `dfc2e67f…` → `50a53b60…` (one occurrence).
- `md5` of that definition (file content without its final newline) =
  `c69a1a801e8377b2121c6d07c2b91a39`, equal to `md5(pg_get_functiondef(…))`
  read on the managed database **[db]** **[disposable]**.
- `md5` of the body = `fe3250af2b461f03f459adf36b43ec21`, equal to
  `md5(prosrc)` on the managed database.
- It reads the HMAC secret with `current_setting('app.settings.parser_attestation_hmac_secret', true)`;
  no secret value is in the file.

The D1 migration, once D3 is decided, would: accept only `md5(prosrc)` =
`fe3250af…` (no-op, managed database) or `5ea1ffff…` (repository build, apply
the one substitution and assert `fe3250af…` afterwards); fail closed on any
other value; assert owner, `SECURITY DEFINER`, `search_path`, `EXECUTE` grants
and the comment before and after; carry no `BEGIN`/`COMMIT` of its own.

## 8. D2: semantic revision `git:10815fb44e165963adfaf07f71c474ca628f4b7f` (prepared, not applied)

Candidate: set Railway `PARSER_REVISION` to the build commit, so semantic and
build revision name the same code.

Validation that it should represent this build:

- The worker documents `PARSER_REVISION` as the identifier of "the deployed
  build" (`services/cs2-demo-parser/settings.py:6`) **[repo]**.
- The declared value `git:5703b1d…` names a tree that differs from the image
  in 17 worker files, `parser.py` included **[repo]**.
- `parser.py` of the image equals that of `2c5cded`, the commit whose parser
  was validated on the real demo by A9.1 (run 38112341484) **[repo]**.
- Not yet validated: whether anything outside this repository (stored
  provenance rows, reports, Canonical rows) keys data on `git:5703b1d…`.
  `r5_real_dem_execution_gate` contains it **[db]**; a read-only scan of the
  tables that store `semantic_revision` is still to be done **[unverified]**.

Consequences of the change, once made:

| Component                                                                               | Effect                                                                                        | Required counterpart                                                                                                                                  |
| --------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Worker `/version`                                                                       | `revision` and `semantic_revision` become `git:10815fb4…`                                     | none                                                                                                                                                  |
| App revision lock (`adapter.ts:55`, env `DEMO_PARSER_EXPECTED_REVISION`)                | rejects the worker (`PARSER_IDENTITY_MISMATCH`) until the expected revision is the same value | code change + Lovable publication, or the Lovable variable                                                                                            |
| Attestation recorder, `assert_verified_parser_provenance`, `r5_real_dem_execution_gate` | still expect `git:5703b1d…`                                                                   | re-pin migration                                                                                                                                      |
| R5.8.3, attestation script, `parserAttestation.ts`                                      | still expect `git:5703b1d…` for both fields                                                   | re-pin PR                                                                                                                                             |
| A Railway variable change                                                               | Railway starts a new deployment                                                               | confirm afterwards that `build.commit` is still `10815fb4…`; if Railway built a newer commit, `PARSER_BUILD_REVISION` and every build pin must follow |

Tests that must exist before the change (part of the re-pin PR):

- worker: `/version` reports the two fields from `PARSER_REVISION` / `PARSER_BUILD_REVISION`, and `declared_revision_matches` compares the build revision with `BUILD_INFO.json`;
- app: a worker whose semantic revision differs from the expected one is rejected; a worker whose build revision differs is rejected; both pins come from separate fields;
- database (disposable): the re-pinned recorder accepts the new identity and rejects `git:5703b1d…`, a removed deployment (`1b5778de`), a wrong critical hash, and a payload whose `custom_domain_version` disagrees with `railway_domain_version`;
- gate: H.3-E stage `runtime` stays PASS and R5.8.3 decision becomes green only when all of the above agree.

Manual procedure, later, in this order:

1. Merge the re-pin PR (app and scripts) without publishing.
2. Apply the reconciliation and re-pin migrations through the authorized single-request procedure; verify with read-only queries.
3. Railway → `cs2-demo-parser` → Variables: `PARSER_REVISION=git:10815fb44e165963adfaf07f71c474ca628f4b7f`. Leave `PARSER_BUILD_REVISION` unchanged. Deploy the staged change.
4. Wait for `SUCCESS`; read `/version`: `revision`, `semantic_revision` and `build_revision` = `git:10815fb4…`, `build.commit` = `10815fb4…`, `declared_revision_matches: true`.
5. Lovable: publish the app (and set `H3E91_EXPECTED_WORKER_BUILD_COMMIT` if not set).
6. Run the H.3-E activation gate; it must report PASS before any attestation.

Rollback of step 3: set `PARSER_REVISION=git:5703b1d88f21ee57fdd1d83722edf30e0f0c6f76` again, or redeploy `3ad4b1fe` from the Railway history.

## 9. D3: what `parser_runtime_provenance_deployment_identity_idx` was for, and why it is gone from the managed database

Decision D3: option (b) at 18:05 -03 (keep the index, investigate), replaced
at 18:37 -03 by option (a) on the evidence below (remove it from repository
builds). The investigation is kept as the record of why.

### 9.1 Origin

`20260921080334_7925a88b-….sql:52` creates it as `CREATE UNIQUE INDEX` over
`(railway_project_id, railway_service_id, railway_environment_id,
deployment_id, deployment_commit, semantic_revision, build_revision)`, and the
recorder of that time used exactly that tuple as its `ON CONFLICT` target
**[repo]**. The managed database recorded that version **[db]**.

### 9.2 R5.8.6's intent is explicit: remove deployment-scoped uniqueness

- Migration header (`20261006120000_…sql:3-15`): the deployment identity "makes
  a second legitimate attestation for the same deployment impossible";
  "different attestations may prove the same frozen deployment" **[repo]**.
- PR #56 (merged 2026-10-06 05:11 UTC, `5385b7d1`), "Root cause confirmed":
  Runtime Attestations #32 and #33 were rejected with
  `PARSER_ATTESTATION_IDEMPOTENCY_CONFLICT` because "the first successful
  attestation consumes the entire frozen deployment identity"; correction:
  "remove the deployment-wide uniqueness constraint", "make
  `attestation_digest` the idempotency key", "preserve nonce uniqueness as the
  replay barrier" **[api]**.
- Test `parserAttestationIdempotencyScope.test.ts`: "moves provenance
  uniqueness from deployment identity to attestation digest" **[repo]**.
- `roadmap.md:83`: Runtime Attestation #36 was recorded as "a distinct
  digest-scoped record under R5.8.6" for the same deployment **[repo]**.

No document, test or migration found states that one provenance row per
deployment is a security requirement. The replay protections the recorder
relies on are the nonce primary key, the `attestation_digest` uniqueness, the
5-minute freshness window, the HMAC signature and the OIDC workflow binding.

### 9.3 Why the repository still has the index

The first R5.8.6 draft raised `R5_8_6_OLD_PROVENANCE_IDEMPOTENCY_CONSTRAINT_NOT_FOUND`
when no **constraint** over those columns existed. Commit `d6944799`
(2026-10-06 01:44 -03, "fix(db): tolerate absent legacy attestation
constraint") turned that into "drop it if present". The object was an
**index**, never a constraint, so on every repository build the lookup finds
nothing and the index stays **[repo]** **[disposable]**. The test kept passing
because it only checks the migration text.

### 9.4 State of the managed database [db]

| Item                                   | Value                                                                                                          |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Indexes on `parser_runtime_provenance` | `parser_runtime_provenance_pkey (id)`, `parser_runtime_provenance_attestation_digest_key (attestation_digest)` |
| Unique / primary constraints           | the same two                                                                                                   |
| Provenance rows                        | 3, all `VERIFIED`                                                                                              |
| Rows per deployment identity           | `1b5778de…` / `5703b1d…`: **2**; `207d0b66…` / `5703b1d…`: 1                                                   |
| Nonces                                 | 3                                                                                                              |
| Recorded statement dropping the index  | none                                                                                                           |

The two rows for `1b5778de` exist only because the index is absent. The index
was dropped outside the migration history **[inferred]**, before Runtime
Attestation #36 (run 37443082666, 2026-10-06 09:27 UTC) **[inferred from the
row count]**.

### 9.5 Consequences of keeping the index (D3) — measured on a disposable database

| Case                                                                                   | Repository build (index present)                                                                                                                                                                                                        | Managed-like (index absent)                        |
| -------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| First attestation of a deployment                                                      | accepted                                                                                                                                                                                                                                | accepted                                           |
| Exact replay                                                                           | rejected, `23505` on `parser_attestation_nonces_pkey`                                                                                                                                                                                   | the same                                           |
| Second, distinct attestation of the same deployment                                    | **rejected**, raw `23505` on `parser_runtime_provenance_deployment_identity_idx`, not caught by `ON CONFLICT (attestation_digest)` (the endpoint would see an unexpected database error, not `PARSER_ATTESTATION_IDEMPOTENCY_CONFLICT`) | accepted; 2 rows                                   |
| `CREATE UNIQUE INDEX …deployment_identity_idx` over two attestations of one deployment | —                                                                                                                                                                                                                                       | **fails**, `23505` "could not create unique index" |

Security reading: the index adds no replay protection beyond the nonce and
digest uniqueness; it limits each deployment to one provenance row for ever.
Restoring it on the managed database would require deleting a VERIFIED
provenance row, which this project forbids. Keeping it in the repository keeps
fresh builds behaving unlike production for every re-attestation.

The owner replaced option (b) with option (a) after this evidence; the
migration is in section 11.

## 10. D1 migration and tests

`supabase/migrations/20261012200000_r5_8_7_reconcile_attestation_recorder_live_definition.sql`

- Starting states accepted: `md5(prosrc)` `fe3250af…` (managed; no-op) or
  `5ea1ffff…` (repository build; exactly one occurrence of `dfc2e67f…` replaced
  by `50a53b60…`, then `fe3250af…` asserted). Anything else:
  `R5_8_7_RECORDER_UNEXPECTED_DEFINITION`, SQLSTATE `55000`, nothing changed.
- Checked before and after: identity arguments, result `uuid`, `plpgsql`,
  function kind, `SECURITY DEFINER`, volatile, not strict,
  `search_path=""`, owner `postgres`, `EXECUTE` for `service_role` and not for
  `anon`, `authenticated`, `sandbox_exec` or `PUBLIC`, and the comment.
- A single `DO` block: no explicit `BEGIN`/`COMMIT`, no data, no grant, no index.
- Rollback for repository builds only:
  `docs/rollback/20261012200000_r5_8_7_recorder_rollback_repository_builds_only.sql`
  (section 11). On the managed database the migration changes nothing, so
  there is nothing to roll back there, and the rollback refuses to run there.

The tests of this migration are in section 11 together with R5.8.8's (the
eight-scenario table that was here described an earlier revision of the probe
and has been replaced).

## 11. R5.8.8: finish R5.8.6 (D3 option a)

`supabase/migrations/20261012210000_r5_8_8_drop_deployment_identity_uniqueness.sql`.
A new corrective migration; no historical migration is edited.

| State found                                                                                                                    | Action                                                                |
| ------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------- |
| index present, `pg_get_indexdef` exactly the original definition, unique, no predicate or expression, not backing a constraint | `DROP INDEX public.parser_runtime_provenance_deployment_identity_idx` |
| index absent and no other unique index over the seven deployment columns                                                       | no-op (notice `R5_8_8_DEPLOYMENT_INDEX_ALREADY_ABSENT`)               |
| index with another definition                                                                                                  | `55000` `R5_8_8_UNEXPECTED_INDEX_DEFINITION`                          |
| another unique index over the deployment columns                                                                               | `55000` `R5_8_8_UNEXPECTED_DEPLOYMENT_UNIQUENESS`                     |
| `UNIQUE (attestation_digest)` on provenance or on nonces, or `PRIMARY KEY (nonce)`, missing                                    | `55000` `R5_8_8_REPLAY_CONTROLS_MISSING`                              |
| recorder not `fe3250af…` (R5.8.7 not applied)                                                                                  | `55000` `R5_8_8_RECORDER_NOT_RECONCILED`                              |

All checks run before and after. No data, grant, or other object is changed;
no explicit `BEGIN`/`COMMIT`.

Rollbacks, both for repository builds only, never for the managed database.
Each begins with an enforced guard, not only a comment: when
`supabase_migrations.schema_migrations.created_by` exists and holds a row
written by the platform (`created_by = 'apikey@lovable.dev'`, which is how the
managed history marks Lovable-applied migrations; 144 of its 150 rows were observed
read-only on 2026-10-12), the rollback raises
`R5_8_7_ROLLBACK_REFUSED_ON_MANAGED_DATABASE` /
`R5_8_8_ROLLBACK_REFUSED_ON_MANAGED_DATABASE` (`55000`) before reading or
changing anything. Builds made by `supabase db reset` or by the tests have no
such row.

- R5.8.8: `docs/rollback/20261012210000_r5_8_8_…` re-creates the index, and
  refuses (`R5_8_8_ROLLBACK_WOULD_REQUIRE_DELETING_ATTESTATIONS`) when two
  rows share a deployment identity. It contains no `DELETE`, `UPDATE` or
  `TRUNCATE`, so it can never remove or rewrite a VERIFIED attestation; it
  also refuses when the index is already present.
- R5.8.7: `docs/rollback/20261012200000_r5_8_7_…` replaces only the function
  body (from `fe3250af…` to `5ea1ffff…`, failing closed from any other state)
  and reads or writes no row. After it, R5.8.8 fails closed
  (`R5_8_8_RECORDER_NOT_RECONCILED`) until R5.8.7 is applied again.

### Test results

Probe `scripts/queue/attestation_recorder_reconciliation_probe.py`; every
scenario in a transaction that is rolled back, synthetic attestations signed
with a throwaway key (`repeat('s', 48)`, set with `set_config(…, true)`), and
the probe refuses any non-local host. Each scenario asserts the specific
SQLSTATE and message, or the catalog/row fingerprints, that it expects; the
CI annotation carries the per-scenario result, so the evidence is the probe's
own decision, not the job's colour. Results in section 12.

| Scenario                                                                  | Expected evidence                                                                                                                                                                                                              |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `d1_reset_build_has_managed_recorder_and_properties`                      | `fe3250af…`, owner `postgres`, `SECURITY DEFINER`, `search_path=""`, `service_role` only                                                                                                                                       |
| `d1_rerun_is_a_no_op`                                                     | function `xmin` unchanged                                                                                                                                                                                                      |
| `d1_unexpected_definition_fails_closed_and_changes_nothing`               | `R5_8_7_RECORDER_UNEXPECTED_DEFINITION`, function unchanged                                                                                                                                                                    |
| `d1_changed_grant_fails_closed`                                           | `R5_8_7_RECORDER_GRANTS_INVALID (before)` for `anon`                                                                                                                                                                           |
| `d1_property_drift_fails_closed`                                          | comment → `…_COMMENT_INVALID`; owner, `search_path`, `SECURITY INVOKER` → `…_PROPERTIES_INVALID`; `EXECUTE` to `PUBLIC`, `service_role` revoked → `…_GRANTS_INVALID`; recorder unchanged                                       |
| `d1_rollback_restores_repository_definition_and_migration_reapplies`      | `5ea1ffff…` then `fe3250af…`; on the old definition the managed blob is rejected and the old one accepted; R5.8.8 refuses while rolled back                                                                                    |
| `rollbacks_refuse_on_a_managed_database`                                  | both rollbacks `…_REFUSED_ON_MANAGED_DATABASE` with a platform history row; catalog and rows identical before and after; recorder `fe3250af…`                                                                                  |
| `r588_reset_build_has_no_deployment_uniqueness_and_keeps_replay_controls` | index absent; digest key on provenance, nonce primary key, digest key on nonces present                                                                                                                                        |
| `r588_absent_index_rerun_changes_no_data_or_object`                       | with two attestations stored (managed-like): fingerprints of relations (oid, name, kind, `xmin`), constraints, functions, and full row digests identical                                                                       |
| `r588_drops_index_with_expected_definition_only`                          | dropped; other objects, constraints, functions and data unchanged                                                                                                                                                              |
| `r588_unexpected_index_definition_fails_closed`                           | `R5_8_8_UNEXPECTED_INDEX_DEFINITION`, index kept                                                                                                                                                                               |
| `r588_other_deployment_uniqueness_fails_closed`                           | `R5_8_8_UNEXPECTED_DEPLOYMENT_UNIQUENESS`                                                                                                                                                                                      |
| `r588_missing_digest_key_fails_closed`                                    | `R5_8_8_REPLAY_CONTROLS_MISSING (before)`                                                                                                                                                                                      |
| `r588_missing_nonce_controls_fail_closed`                                 | nonce primary key or nonce digest key dropped → `R5_8_8_REPLAY_CONTROLS_MISSING (before)`                                                                                                                                      |
| `r588_constraint_backed_index_fails_closed`                               | the index backing a `UNIQUE` constraint → `R5_8_8_UNEXPECTED_INDEX_DEFINITION`                                                                                                                                                 |
| `two_distinct_attestations_of_one_deployment_coexist`                     | both accepted, 2 VERIFIED rows                                                                                                                                                                                                 |
| `replay_reused_nonce_and_duplicate_digest_rejected`                       | `23505` on `parser_attestation_nonces_pkey` (replay and reused nonce), `parser_attestation_nonces_attestation_digest_key`, `parser_runtime_provenance_attestation_digest_key`                                                  |
| `invalid_attestations_rejected_by_their_controls`                         | `PARSER_ATTESTATION_SIGNATURE_INVALID` (`42501`), `…_DIGEST_MISMATCH`, `…_FRESHNESS_INVALID`, `…_BINDING_INVALID` (deployment `3ad4b1fe`), `…_CRITICAL_HASH_MISMATCH` (`dfc2e67f…`), `…_SECRET_NOT_CONFIGURED`; 0 rows written |
| `r588_rollback_never_deletes_attestations`                                | over two attestations: `R5_8_8_ROLLBACK_WOULD_REQUIRE_DELETING_ATTESTATIONS`; data and objects unchanged                                                                                                                       |
| `r588_rollback_and_reapply_on_a_single_attestation`                       | index restored, second attestation rejected `23505` on the index; migration drops it again, second attestation accepted                                                                                                        |

Contract tests `parserAttestationRecorderReconciliation.contract.test.ts`
(9 tests: text-level guarantees — accepted hashes, only the worker blob
substituted, no `INSERT`/`UPDATE`/`DELETE`/`TRUNCATE`/`GRANT`/`REVOKE`, a
single `DROP`, rollbacks guarded and free of `DELETE`/`TRUNCATE`/`UPDATE`).

### Future operational sequence (each step separately authorized)

1. Review and merge this PR. Merging changes no database.
2. Managed database, through the authorized single-request procedure, read-only
   preflight first (recorder `fe3250af…`, index absent, digest keys and nonce
   primary key present, history without `20261012200000`/`20261012210000`):
   apply `20261012200000`, then `20261012210000`. On the managed database both
   are no-ops that only add their history rows; verify with the same queries.
3. Re-pin PR for the release identity (sections 2 and 8), with its own
   migration and tests.
4. Railway `PARSER_REVISION` (D2), Lovable variables and publication, as in
   section 8.
5. H.3-E activation gate PASS before any attestation is requested.

## 12. Final independent review (2026-10-12, requested 19:07 -03)

Scope: the final diff of both migrations, both rollbacks, the probe, the
contract tests and the workflow step. Nothing was applied to the managed
database; Railway, secrets and Lovable were not touched; no attestation was
requested; no DEM, Attempt 9 or Canonical write. `H3E91_DEPLOYED_SOURCE_PARITY_UNVERIFIED`
is preserved. D2 remains pending.

### Problems found by the review, and fixed

1. **Rollbacks restricted to repository builds only by comments.** Both now
   refuse with an enforced guard on the managed history marker (section 11);
   covered by `rollbacks_refuse_on_a_managed_database`. Commit `b7b15e71`.
2. **Documented fail-closed states without a test** (owner, `search_path`,
   `SECURITY INVOKER`, comment, `PUBLIC`/`service_role` grants; nonce controls;
   constraint-backed index). Four scenarios added, the probe went from 16 to 20.
   Commit `b7b15e71`.
3. **The new owner-drift case failed on PostgreSQL 17 in CI**
   ([run 38315025867](https://github.com/GameProAcademy/cs2-pro-hub/actions/runs/38315025867),
   annotation `d1_property_drift_fails_closed` FAIL, 19/20) while passing on
   PostgreSQL 16 locally. Cause: on the Supabase stack `postgres` is not a
   superuser and cannot make `service_role` the recorder owner, so the drift
   setup itself failed (`pg_temp.drift … line 7 at EXECUTE`) before the
   migration ran — a probe defect, not a migration defect, but exactly what a
   green-only reading would have missed. Fix: the owner drift uses a
   transaction-scoped `NOLOGIN` role, and any drift that cannot be set up now
   raises `PROBE_DRIFT_SETUP_FAILED` with its cause. Commit `6c88eed1`.
4. Count in this document corrected: 144 of the 150 managed history rows carry
   `created_by = 'apikey@lovable.dev'` (read-only query, 2026-10-12).

### Evidence

| Criterion                                                                                      | Evidence                                                                                                                                                                                                                                                                                  |
| ---------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R5.8.7 changes no data, permission, or the managed definition                                  | Migration contains no `INSERT`/`UPDATE`/`DELETE`/`TRUNCATE`/`GRANT`/`REVOKE`/index DDL (contract test); on `fe3250af…` it only emits a notice (`d1_rerun_is_a_no_op`: function `xmin` unchanged); properties, grants and comment asserted before and after                                |
| R5.8.8 deletes or modifies no attestation                                                      | Only statement with effect is one `DROP INDEX` of the exact original definition; `r588_absent_index_rerun_changes_no_data_or_object` proves identical row digests with two attestations stored                                                                                            |
| Fail closed on any unexpected state                                                            | 9 distinct `55000` errors exercised by scenarios (sections 11 table)                                                                                                                                                                                                                      |
| PostgreSQL 16                                                                                  | Local disposable cluster, database built from all 158 repository migrations: probe 20/20 PASS on `6c88eed1`; temporary role not left behind (0 rows in `pg_roles`)                                                                                                                        |
| PostgreSQL 17                                                                                  | Supabase local stack after `supabase db reset`, [run 38316203964, job 115033692550](https://github.com/GameProAcademy/cs2-pro-hub/actions/runs/38316203964/job/115033692550): annotation `ATTESTATION_RECORDER_RECONCILIATION` 20/20 PASS, other probes 13/13, 22/22, 12/12               |
| Re-run and rollback                                                                            | `d1_rerun_is_a_no_op`, `r588_absent_index_rerun_changes_no_data_or_object`, `d1_rollback_…_reapplies`, `r588_rollback_and_reapply_on_a_single_attestation` on both versions                                                                                                               |
| Rollbacks never need deleting VERIFIED attestations                                            | R5.8.8 rollback contains no `DELETE`/`UPDATE`/`TRUNCATE` and refuses over two rows (`r588_rollback_never_deletes_attestations`); R5.8.7 rollback touches no row                                                                                                                           |
| Workflow exposes no secrets, sends no real attestation, writes nothing to the managed database | Step env is only `QUEUE_PROBE_PGHOST=127.0.0.1`, port `54322`, the local stack's default password; no `secrets.*`; workflow `permissions: contents: read`; probe calls `refuse_non_local()`, reports `LOCAL_DISPOSABLE_ONLY`, signs with a throwaway key and rolls back every transaction |
| Managed database still in the expected starting state                                          | Read-only query (2026-10-12): PostgreSQL 17.6, recorder `fe3250af…`, deployment index absent, 3/3 replay controls, 3 provenance rows, 3 nonces, 150 history rows, neither `20261012200000` nor `20261012210000` recorded                                                                  |

Files: [R5.8.7](../supabase/migrations/20261012200000_r5_8_7_reconcile_attestation_recorder_live_definition.sql),
[R5.8.8](../supabase/migrations/20261012210000_r5_8_8_drop_deployment_identity_uniqueness.sql),
[R5.8.7 rollback](rollback/20261012200000_r5_8_7_recorder_rollback_repository_builds_only.sql),
[R5.8.8 rollback](rollback/20261012210000_r5_8_8_deployment_uniqueness_rollback_repository_builds_only.sql),
[probe](../scripts/queue/attestation_recorder_reconciliation_probe.py),
[contract tests](../src/lib/pipeline/__tests__/parserAttestationRecorderReconciliation.contract.test.ts),
[workflow](../.github/workflows/queue-semantics-probe.yml),
[Live reference](reference/record_parser_runtime_attestation.live-2026-10-12.sql).

Limits that remain (not blockers for merging; blockers for later steps): the
H.3-E activation gate still fails its R5.8.3/R5.8.4 decisions on stale pins
(run 38306322120) until the re-pin PR; D2 (`PARSER_REVISION`) is not applied;
applying these migrations to the managed database is a separate, separately
authorized operation.

## 13. D2 resolved by evidence, and why R5.8.3 / R5.8.4 looked green (2026-10-12, after #97)

### 13.1 What runs, measured independently

| Source (read-only, 2026-10-12 ~23:10 UTC)                | Observation                                                                                                                                                                            |
| -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Railway `list-deployments` (SUCCESS)                     | active deployment `3ad4b1fe-9b9e-4fec-b79a-4215d27aab29`, commit `10815fb44e165963adfaf07f71c474ca628f4b7f`, branch `main`; every later push `SKIPPED` (#94–#97)                       |
| Railway service config                                   | source `GameProAcademy/cs2-pro-hub@main`, root `services/cs2-demo-parser`                                                                                                              |
| `/version` (Railway domain)                              | `parser.semantic_revision = git:5703b1d8…`, `parser.build_revision = git:10815fb4…`, `build.commit = 10815fb4…`, `build.embedded = true`, `declared_revision_matches = true`           |
| `/health`                                                | `{"status":"ok"}`                                                                                                                                                                      |
| git, worker tree `services/cs2-demo-parser`              | `10815fb4` = `main` = `8120c12a`; `5703b1d8` = `bf25eb86`                                                                                                                              |
| git, critical blobs at `5703b1d8` / `10815fb4`           | `parser.py` `9d21670e`/`981f6261`; `adapter.py` `34ce0f19`/`34ce0f19`; `worker.py` `dfc2e67f`/`ecaac396`; `raw_evidence.py` `750195c1`/`46df350b`; `settings.py` `35eecfb0`/`dc76db86` |
| `git diff 5703b1d8 10815fb4 -- services/cs2-demo-parser` | 39 files; `parser.py` changes failure semantics (`NON_DEMO_FAILURES`: cancellation and resource exhaustion now end the parse instead of being recorded as missing demo data)           |

**Proven:** `git:5703b1d8…` does not describe the deployed code: 4 of the 5
critical files and the parser's failure behaviour differ. The only revision
the evidence supports for the running image is its own build commit,
`git:10815fb44e165963adfaf07f71c474ca628f4b7f` (the first commit of `main`
with worker tree `8120c12a`; its parent `a5dcdfdb` has `0bea75c3`).

**Why `declared_revision_matches: true` did not show it:**
`services/cs2-demo-parser/app.py:412-417` compares
`PARSER_BUILD_REVISION or PARSER_REVISION` with the embedded commit. With
`PARSER_BUILD_REVISION` set, `PARSER_REVISION` (the semantic revision) is never
compared with anything. The H.3-E activation gate inherited the same blind
spot (`evaluate_runtime` checked only that flag).

**Every pin still names the removed runtime.** `scripts/parser_runtime_attestation.py:19-31`
(branch `infra/cs2-parser-worker-v8`, commit `5703b1d8`, deployment `1b5778de`,
source `91aeee85`, worker blob `50a53b60`), `src/lib/parserAttestation.ts`, the
managed recorder (section 7), `.github/workflows/parser-runtime-attestation.yml:33-34`
and `.github/workflows/cs2-parser-worker-ci.yml:44-46`. The worker blob
`50a53b60` exists only at `91aeee85`/`f88b6453`; the deployed one is `ecaac396`.
Consequently any real attestation of the current runtime would be rejected by
the managed recorder (binding and critical-hash checks), and the existing
VERIFIED rows record `deployment_commit = 5703b1d8` for deployment `1b5778de`,
whose Railway source was `91aeee85`.

### 13.2 Why R5.8.3 and R5.8.4 were `success` while blocked

1. `r5-8-3-read-only-preflight.yml`: `python … | tee r5-8-3-preflight.json`
   without `shell: bash`; the default `bash -e {0}` has no `pipefail`, so the
   pipeline's status was `tee`'s (0) and a BLOCKED preflight (exit 1) passed.
   It was the only `| tee` in the repository without `pipefail`.
2. `r5-8-4-gate-reconciliation.yml`: the reconcile step printed `decision` and
   always exited 0; `test_suite_passed=True` was hard-coded and ran _before_
   the tests; it checked out `main` instead of the source run's commit.
3. The governance tests in `scripts/tests/` ran only after a merge to main,
   never on a pull request.

No workflow still depends on `github.event.before` (that cause was removed by #94).

### 13.3 Fix (this PR)

- R5.8.3 writes its evidence itself (`R583_EVIDENCE_OUT`, no pipe), runs under
  `set -euo pipefail`, exits 1 unless GREEN, uploads the evidence anyway and
  publishes `::error title=R5.8.3 decision::{decision, failures}`. Tests run first.
  It now also checks, against git and independently of every pin, that the
  semantic revision names a commit whose worker tree is the build's
  (`SEMANTIC_REVISION_DOES_NOT_DESCRIBE_BUILD`), and that `build_revision`
  is the embedded commit.
- R5.8.4 runs for R5.8.3 runs that succeeded _or failed_, checks out their
  commit, derives `remote_ci`/`python_tests` from the R5.8.3 run's own
  focused-test step, runs its tests first, publishes its decision and exits 1
  unless the 32-gate matrix is complete.
- The activation gate reads the evidence of failed R5.8.3/R5.8.4 runs (so it
  reports the real reason instead of SKIPPED, while the run itself still counts
  as FAIL), and checks the semantic revision as above.
- The governance tests run on every pull request (a step of `Main required gates`, so the three-gate contract is unchanged).

### 13.4 What remains blocked, and why it cannot be fixed in the repository alone

R5.8.4's matrix includes `python_wasm_parity`, `determinism`,
`persistence_validation`, `provenance_verified`, `hmac_configured`,
`transport_secret_configured`, `railway_token_configured`, `endpoint_configured`,
`oidc_operational`, `live_health_exact`, `tick_authority`, `retention_guard`,
`attempt_9_absent`, `metrics_uncontaminated`, `features_uncontaminated`,
`canonical_uncontaminated`, `runtime_frozen` and `db_git_digest_parity`, none of
which R5.8.3 evidence can prove. Several are _outputs_ of the real-DEM run. By
construction R5.8.4 is BLOCKED before that run; this PR makes that visible, it
does not and must not turn it into PASS.

The identity chain needs, in order, operations outside the repository:

1. Railway `PARSER_REVISION = git:10815fb44e165963adfaf07f71c474ca628f4b7f`
   (changing a variable creates a new deployment id);
2. a re-pin PR naming that deployment id, branch `main`, build/semantic
   `10815fb4`, and the current critical blobs, with a new recorder migration;
3. applying that migration to the managed database;
4. a fresh attestation through the approved workflow.
   Each needs its own authorization.

## Update 2026-10-17 — semantic/build identity and approved workflow pin

This dated addendum records the current investigation without rewriting earlier release history.

### Current identity contract

- Semantic parser revision: `git:c2e045b0f71a7699c935b65ffe514fe526889de3`.
- Build/source commit embedded in the reference worker image: `git:eaaa2c8d548c1b0eda3dca1ffc3d36c1e5af6aa1`.
- Verified `services/cs2-demo-parser/worker.py` Git blob at that build: `23a5f8624955181ad9033221cfae00138c7228dc`.
- Semantic identity and build identity are separate contract fields and must not be collapsed.

### Fresh main-branch evidence observed

- R5.8.3 run [39041686075](https://github.com/GameProAcademy/cs2-pro-hub/actions/runs/39041686075), main SHA `7b88f68c1797f8a81cacb9b00c140a49a52df978`, concluded `failure`. Its read-only evidence reported both public `/version` endpoints serving semantic revision `git:c2e045...` and build revision `git:c2e045...`, while the embedded build/source commit was `eaaa2c8...`. The resulting blockers were `RUNTIME_IDENTITY_MISMATCH` and `BUILD_REVISION_NOT_EMBEDDED_COMMIT`.
- H.3-E activation gate [39043542007](https://github.com/GameProAcademy/cs2-pro-hub/actions/runs/39043542007), same main SHA, concluded `failure`. It reported `DECLARED_REVISION_MISMATCH`, `PARSER_LOCK_NOT_REQUIRED`, `PARSER_LOCK_REVISION_MISMATCH`, `PARSER_LOCK_BUILD_MISMATCH`, and `SNAPSHOT_UNUSABLE`. The app-side expected revision and build revision both came from environment and were both pinned to the historical `60099ed3...` value.
- These are external configuration/runtime blockers. A green code workflow alone cannot clear them. The main-branch R5.8.3/R5.8.4/H.3-E results remain failures until fresh evidence proves otherwise.

### Repository-side corrections under PR #151

- The attestation workflow's old hard-coded `60099ed3...` ancestry check was replaced with checks that load `COMMIT` and `BUILD_COMMIT` from `scripts/parser_runtime_attestation.py` and verify both are present on `main`.
- The reviewed workflow blob is now `f5e8ffb19d03dca410591f8d2fd38dc47a3ca485`, matched by both `scripts/approved_attestation_workflow.json` and the TypeScript registry.
- The additive migration `20261017180000_r5_8_12_repin_workflow_source_sha.sql` preserves R5.8.11/R5.8.11b migration files and updates the three current attestation/provenance function definitions from the previous workflow blob to the new blob. It is source code only and has **not** been applied to production. The disposable-database CI must prove it before it can be considered ready.
- Regression tests were added/updated to prevent reintroducing the old workflow ancestry pin and to preserve the historical migration pins while checking the new forward migration.

### Production remediation still requires authorized configuration changes

The latest gate evidence indicates these values are required for a future approved repair:

- Railway worker: `PARSER_REVISION=git:c2e045b0f71a7699c935b65ffe514fe526889de3`; `PARSER_BUILD_REVISION=git:eaaa2c8d548c1b0eda3dca1ffc3d36c1e5af6aa1`, after confirming the deployed image's embedded `build.commit` remains the latter.
- App runtime: `DEMO_PARSER_EXPECTED_REVISION=git:c2e045b0f71a7699c935b65ffe514fe526889de3`; `DEMO_PARSER_EXPECTED_BUILD_REVISION=git:eaaa2c8d548c1b0eda3dca1ffc3d36c1e5af6aa1`; `DEMO_PARSER_REVISION_REQUIRED=true`; `DEMO_PARSER_BUILD_REVISION_REQUIRED=true`.

These are a repair target derived from the gate's observed payload, not a claim that variables have been changed. The connected Railway tool withheld variable values, and no Lovable action or production change was performed. Before modifying production, preserve the current configuration, confirm authorization and rollback, then re-run the official read-only preflight and reconciler. Do not run a real DEM, attestation delivery, provenance write, Attempt 9 or Canonical while the relevant gates remain blocked.

### Current decision

R5.8.3: `BLOCKED`; R5.8.4: `NOT_PROVEN`; H.3-E: `BLOCKED`. PR #151 remains open and unmerged. Only CI results bound to its final HEAD may be treated as approval evidence. No production deployment, variable change, database migration, ledger/provenance write or Lovable publication is authorized by this addendum.

## Update 2026-10-17 — R5.8.12 current workflow pin and disposable probe correction

The R5.8.11 candidate spec and migrations remain immutable records of their original reviewed workflow blob `523cee5b0fecc21c7ce2b5f538b42670eec3fed1`. They are not the active source of the current workflow pin after the workflow content changed.

Added `docs/reference/r5_8_12/spec.json` as the current candidate pin set. It carries forward the same independently observed deployment/runtime fields and critical-file hashes from R5.8.11, while advancing `workflow_source_sha` to the reviewed current blob `f5e8ffb19d03dca410591f8d2fd38dc47a3ca485` and regenerating the two boundary-function MD5 targets for the updated database function bodies. It preserves the independently observed deployment/runtime fields and critical-file hashes; R5.8.11 remains unchanged.

The Queue Semantics failure was caused by a stale fixture binding: the shared disposable attestation fixture rendered the historical R5.8.11 workflow blob even after the schema prelude applied R5.8.12, so the current recorder correctly rejected all six otherwise legitimate lineage fixtures with `PARSER_ATTESTATION_BINDING_INVALID` (SQLSTATE `55000`). The fixture now derives its workflow binding from the R5.8.12 spec. A separate negative case deliberately tampers with both workflow identity fields and requires the recorder to reject the payload, preserving fail-closed behavior.

The release-governance failures also exposed a brittle test expecting the literal shell string `git cat-file -e`, although the workflow invokes the same Git operation using a subprocess argument tuple. The test now checks the actual command arguments. The R5.8.10 historical-artifact test no longer treats its old workflow blob as the current pin; the verifier reports that mismatch and continues evaluating independent identity failures instead of returning early. This does not rewrite R5.8.10/R5.8.11 migrations or their historical specs.

Validation remains pending until focused tests, full Queue Semantics Probe (including RLS and reconciliation), Quality Gates and all release gates finish on the new exact HEAD. No managed database, Railway, Lovable, provenance, ledger, or production state was changed.

## Follow-up 2026-10-17 — disposable legacy-probe baseline

Quality Gates, contract-sensitive parser tests, parser tests, web lint/build, the queue-semantics-v2 probe (8/8), and the two-user RLS probe passed on `af28940a6e8774b46bca82d0ad72b164356cc80f`. The complete Queue Semantics job still failed in the historical R5.8.7/R5.8.8 recorder-reconciliation probe: its baseline builder recognized only R5.8.11 and earlier recorder fingerprints, while the newly applied R5.8.12 recorder had MD5 `321d649a3defcf3daf61de8b5f6d6ad2`. It consequently skipped the required rewind and produced downstream baseline failures.

Added a fail-closed R5.8.12 rollback script for disposable/history-replay use. It requires exactly two current-pin occurrences per target function, reverses only those occurrences, restores the exact R5.8.11/R5.8.11b comments, checks the prior recorder/boundary function MD5s and security properties, and rejects mixed or unknown states. The legacy probe now rewinds R5.8.12 before older migrations inside its own transaction; the current gate-semantics probe continues to retain R5.8.12 and separately tests idempotent reapplication plus unknown/mixed-state rejection and transaction rollback. The migration itself now requires exactly two expected occurrences for each of the three functions rather than accepting any positive count.

This fix has not been validated until a fresh CI run completes. The previous run's R5.8.7/R5.8.8 results are failures and are not counted as passing. No managed database changes were made.

The R5.8.12 migration also snapshots and compares each target function's owner, ACL/grants, SECURITY DEFINER flag, volatility, strictness, search-path config, language, return/argument signature, variadic/parallel/leakproof settings, cost/rows and support function before and after the replacement. Any property drift raises `R5_8_12_FUNCTION_PROPERTIES_CHANGED` and rolls the entire migration back.

The latest disposable run produced PASS reports for queue semantics (12/12), queue recovery (22/22), and canonical persistence (17/17). The only failure in the recorder-reconciliation report was an obsolete assertion that the repository reset head should still be the R5.8.11 recorder MD5; the observed current head is the expected R5.8.12 recorder MD5 `321d649a3defcf3daf61de8b5f6d6ad2`. The R5.8.12 rollback ran and the historical scenarios otherwise passed. Updated that baseline assertion to identify R5.8.12 as the reset head; historical R5.8.11 target checks remain in the rollback transition and committed artifact tests.

The Quality Gates run on SHA `6916364e5744f590be2046396f4511bfecb05f7c` failed its R5.8.12 source-level test because the test assumed the migration's first non-whitespace bytes were `BEGIN;`; the migration correctly starts with explanatory SQL comments. The assertion now checks the first and last non-comment SQL statements. The same test now compares the R5.8.12 candidate's boundary-function MD5 metadata against the generator's computed target values; the candidate currently carries the prior R5.8.11 values, so the next focused run will reveal the exact regenerated hashes for correction. The F553 R11.2 engine step in that run was cancelled when a newer commit superseded it; the subsequent missing-evidence errors are a fail-closed consequence of cancellation, not a completed R11.2 execution result. A fresh uninterrupted F553 run is still required.

The first metadata comparison used `r5_8_11.targets(spec)`, but that helper deliberately returns the spec's recorded boundary MD5 values because those hashes must be observed from PostgreSQL, not inferred from Python-generated SQL. Replaced that tautological check with a direct read of `pg_proc.prosrc` MD5s from the reconstructed disposable database. The direct check correctly failed closed: live PostgreSQL reported boundary-function MD5s `e62a11f966063440eaacb636c608c33a` for `assert_verified_parser_provenance` and `f74d8af991b7ec6f33d9aabbef00c4fc` for `enforce_approved_attestation_workflow`, while the candidate spec still carried the historical R5.8.11 values `f5e27fc3961d7d4bee50d440862f39cc` and `f95e6a50fd78a5aef78feb4d0dd7fdd1`. Updated the current R5.8.12 spec with the observed disposable-PostgreSQL values and preserved the historical pair under `r5_8_11_database_target_md5`. The recorder's new target remains `321d649a3defcf3daf61de8b5f6d6ad2`.

The release-governance unit run on the superseded SHA `b77a063e1e7195bc71ebd5ca3a39511401a1383d` found a test-only `NameError`: the migration test referenced the R5.8.12 spec object without loading it in that test's local scope. Added the local spec load; this does not change the migration or runtime behavior. The current SHA must pass a fresh full run before this fix is accepted.

## 2026-10-17 — Latest SHA-bound CI and independent release-gate reconciliation

### Repository and CI evidence

- Branch: `fix/parser-identity-build-hash-20261017`
- PR: #151, still open and not merged.
- Validated branch HEAD: `a31ac314d9ef35a210dcdd7c6fcda1d2887c55bf`
- Base/main SHA at inspection: `7b88f68c1797f8a81cacb9b00c140a49a52df978`
- Quality Gates run `39061687724`: completed `success` at the exact HEAD above; jobs Contract-sensitive parser tests, F553 R11.2 EXECUTION, CS2 parser tests, Web tests/lint/build, and Main required gates all completed `success`.
- Queue Semantics Probe run `39061687715`: completed `success` at the same HEAD; both Queue semantics on a disposable database and Queue recovery end to end completed `success`.
- Queue artifact digest: `sha256:a44b84abce02ec46ed3cf71c2fdb34cc91b32b44221a4e542c85f21ecd7af203`.
- Disposable reports: queue semantics 12/12, recovery protocol 22/22, canonical persistence 17/17, attestation recorder reconciliation 21/21, gate semantics V2 10/10, two-user RLS 1/1. Queue E2E used only a public 60,601,900-byte fixture and explicitly does not claim exactly-once execution.
- Release governance in Main required gates: 220 passed, 8 subtests passed.
- F553 Job A's artifact for this PR merge ref reports the mandatory disposable scenarios passing, but `final_ci=NOT_PROVEN` and `final_decision=BLOCKED`; the successful job exit is not itself evidence that the independent final-CI gate is closed. Production writes, Railway authorization, real DEM, and Canonical remain false.
- No evidence from superseded SHAs is used to claim current CI success.

### Root causes resolved in code / disposable database

- The previous Queue Semantics failure `PARSER_ATTESTATION_BINDING_INVALID` across lineage cases is no longer reproduced: the current gate semantics V2 probe reports 10/10 PASS, including positive and negative binding validation. The full Queue Semantics Probe and downstream RLS, recorder, and historical pin probes all completed successfully.
- R5.8.12 disposable-chain checks and release-governance tests pass at the validated HEAD. R5.8.11 and R5.8.11b historical migration files remain unchanged. Current spec records the observed disposable PostgreSQL `pg_proc.prosrc` MD5s; historical boundary hashes are retained separately.
- The current workflow blob pin is `f5e8ffb19d03dca410591f8d2fd38dc47a3ca485`; semantic revision `git:c2e045b0f71a7699c935b65ffe514fe526889de3`, build/source commit `git:eaaa2c8d548c1b0eda3dca1ffc3d36c1e5af6aa1`, and worker.py blob `23a5f8624955181ad9033221cfae00138c7228dc` remain distinct roles.

### External read-only evidence — release remains blocked

- Latest R5.8.3 artifact available on main: run `39041686075`, SHA `7b88f68c1797f8a81cacb9b00c140a49a52df978`, decision `BLOCKED`.
- Railway project `CS2 Pro Parser Worker`, service `cs2-demo-parser`, environment `production`; active successful deployment `ce9b760d-c92f-4da1-a3e6-dd105d49585c`, source/build commit `eaaa2c8d548c1b0eda3dca1ffc3d36c1e5af6aa1`.
- Both worker `/health` endpoints returned `{"status":"ok"}` during the R5.8.3 preflight, but both `/version` endpoints declared `build_revision=git:c2e045b0f71a7699c935b65ffe514fe526889de3` while the embedded build commit was `eaaa2c8d548c1b0eda3dca1ffc3d36c1e5af6aa1`. R5.8.3 therefore reported `RUNTIME_IDENTITY_MISMATCH` and `BUILD_REVISION_NOT_EMBEDDED_COMMIT` for both domains. All five pinned critical file hashes matched the preflight's pins.
- R5.8.3 on main still observed workflow/registry hash `523cee5b0fecc21c7ce2b5f538b42670eec3fed1`; PR #151 advances the repository workflow and registry to the actual current workflow blob hash above. This source pin cannot be treated as fixed in production until the corrected source is merged and the read-only preflight reruns against the new main SHA.
- R5.8.4 run `39041703830` remains `BLOCKED`; `live_version_exact` is not verified and the 32-gate matrix has further `NOT_PROVEN` gates.
- H.3-E run `39043542007` remains `FAIL/BLOCKED`: managed snapshot was rejected as `SNAPSHOT_FROM_UNEXPECTED_DATABASE_STATE`; the app parser lock was not required and expected historical semantic/build pins `60099ed3eaf959d888762bf55043255a63a6a766`, mismatching both served runtime pins. Managed-snapshot dependent gates remain `NOT_PROVEN`.
- Public endpoint access through this chat's web viewer was unavailable; endpoint values above are supported by the actual R5.8.3 GitHub Actions artifact, not inferred from that viewer.
- Railway variable values are redacted by the Railway connector. No variable values were changed, no deployment was created, and no managed database or Lovable mutation was made.

### Decision

- Code CI at the validated SHA: `PASS`.
- R5.8.3: `BLOCKED` on the latest available main evidence.
- R5.8.4: `BLOCKED / NOT_PROVEN`.
- H.3-E: `BLOCKED`.
- Merge: `NOT PERFORMED`; the user's release rule prohibits merging while release prerequisites are blocked.
- Production migration/configuration/deploy, runtime attestation, real DEM, Attempt 9, Canonical and Lovable publication: `NOT EXECUTED`.
- Next actions: obtain explicit operational authorization for the app/runtime lock correction and managed-snapshot evidence path; make only the authorized configuration changes after their prerequisites are reviewed; then rerun R5.8.3 on the resulting main SHA, allow R5.8.4 and H.3-E to reconcile that fresh evidence, and only then reconsider merge/release under the repository's policy.

## 2026-10-17 — Queue probe artifact completeness correction

Inspection of the successful Queue Semantics artifact on SHA `a31ac314d9ef35a210dcdd7c6fcda1d2887c55bf` found that the workflow generated and used the Gate Semantics V2 report, two-user RLS report, and R5.8.10 re-pin report, but did not include those three files in the downloadable `queue-semantics-report` artifact. The annotations contained summary verdicts, but that was insufficient for the requested full audit trail.

Updated `.github/workflows/queue-semantics-probe.yml` to upload `gate-semantics-v2-report.json`, `rls-two-users-report.json`, and `r5-8-10-report.txt` alongside the existing reports. Added `scripts/tests/test_queue_semantics_artifact_manifest.py` to assert every generated report is included in the artifact manifest. This changes evidence preservation only; it does not change acceptance criteria, fixture semantics, runtime behavior, or gate strictness.

The documentation-only HEAD `557c6fd1a11d2ad9d7e24c17ef97b483028b9d71` had fresh Quality Gates and Queue Semantics runs in progress when this auditability gap was identified. Those runs are superseded by this correction and are not treated as final-SHA evidence. The last complete green code run remains SHA `a31ac314d9ef35a210dcdd7c6fcda1d2887c55bf`; a new full run is required on the correction commit.

## 2026-10-18 — latest exact-SHA CI and R5.8.4 artifact-selection defect

### Branch and CI evidence

- Branch: `fix/parser-identity-build-hash-20261017`.
- HEAD at inspection: `9b5fb94642a36b1e85b241ce6c2cd6f0ae59a150`; base `main` remains `7b88f68c1797f8a81cacb9b00c140a49a52df978`. GitHub compare reports 44 commits ahead, 0 behind.
- Quality Gates run [39081113334](https://github.com/GameProAcademy/cs2-pro-hub/actions/runs/39081113334): success, five jobs succeeded.
- Queue Semantics Probe run [39081113359](https://github.com/GameProAcademy/cs2-pro-hub/actions/runs/39081113359): success, both jobs succeeded.
- Downloaded Queue Semantics report digest: `sha256:a44b84abce02ec46ed3cf71c2fdb34cc91b32b44221a4e542c85f21ecd7af203`. The artifact records queue semantics 12/12, recovery 22/22, synthetic canonical persistence 17/17, recorder reconciliation 21/21, Gate Semantics V2 10/10, RLS two-user 1/1; the separate queue E2E report records 16/16 PASS. These are disposable/synthetic or public-fixture results, not proof of production identity.
- The F553 artifact preserves a deliberate distinction: disposable cases pass, but `final_ci=NOT_PROVEN` in Job A's report until independent final-CI evidence is bound. The successful aggregate Quality Gates workflow does not by itself authorize real DEM, Canonical or production writes.

### Newly identified R5.8.4 workflow defect

- The latest R5.8.4 run [39080566714](https://github.com/GameProAcademy/cs2-pro-hub/actions/runs/39080566714), source R5.8.3 run [39041686075](https://github.com/GameProAcademy/cs2-pro-hub/actions/runs/39041686075), failed before the 32-gate reconciler because two artifacts existed for the same R5.8.3 run/SHA after a rerun. The log reports `EXPECTED_ONE_R583_ARTIFACT_GOT_2`; the reconciler and 32-gate matrix were skipped. This is an evidence-selection ambiguity and must not be reported as a verdict on all 32 gates.
- This change gives each R5.8.3 artifact an explicit `run_attempt` suffix and makes R5.8.4 select exactly one artifact by run ID, SHA and attempt. Historical duplicate artifacts are retained; no artifact is deleted and no acceptance criterion is relaxed.
- Regression coverage verifies that a later attempt is selected over an older attempt, and that duplicate, missing, expired, wrong-run or wrong-SHA artifacts fail closed.

### Current external gate decision

- R5.8.3: `BLOCKED`; latest available preflight evidence observed both live /version endpoints declaring semantic and build revisions as `git:c2e045b0f71a7699c935b65ffe514fe526889de3`, which does not match the embedded build commit `eaaa2c8d548c1b0eda3dca1ffc3d36c1e5af6aa1`.
- R5.8.4: `NOT_PROVEN` for its 32-gate matrix because artifact selection failed before reconciliation. It is not a pass.
- H.3-E: `BLOCKED`; its latest available evidence reports `PARSER_LOCK_NOT_REQUIRED`, semantic/build lock mismatches against the historical `60099ed3eaf959d888762bf55043255a63a6a766`, and `SNAPSHOT_FROM_UNEXPECTED_DATABASE_STATE`.
- Railway connector reports deployment `ce9b760d-c92f-4da1-a3e6-dd105d49585c` as SUCCESS for source commit `eaaa2c8d548c1b0eda3dca1ffc3d36c1e5af6aa1`. Variable values are redacted; no production variable, secret, deployment, database or ledger mutation was made.
- Direct public endpoint requests from the web viewer were unavailable; runtime values above come from the actual GitHub Actions evidence artifact. No merge, production migration, deploy, real DEM, Attempt 9, Canonical or Lovable publication is authorized by these CI results.

## 2026-10-18 — exact-SHA CI pass and fresh read-only external gate recheck

### Candidate branch and code CI

- PR #151 remains open/unmerged. Branch `fix/parser-identity-build-hash-20261017` HEAD: `afae99b1c0954ee3ad9ec9f29380aa37b1807337`; base `main`: `7b88f68c1797f8a81cacb9b00c140a49a52df978`. Compare: 45 commits ahead, 0 behind.
- Quality Gates [39091211520](https://github.com/GameProAcademy/cs2-pro-hub/actions/runs/39091211520): SUCCESS on the exact candidate SHA; all five jobs succeeded, including Web tests/lint/build, CS2 parser tests, contract-sensitive parser tests, F553 R11.2 and Main required gates.
- Queue Semantics Probe [39091211600](https://github.com/GameProAcademy/cs2-pro-hub/actions/runs/39091211600): SUCCESS on the same exact SHA; both jobs succeeded. Disposable PostgreSQL schema rebuilt from repository migrations. Queue semantics 12/12, recovery 22/22, canonical persistence idempotency 17/17, Gate Semantics V2 10/10, RLS two-user isolation 1/1, recorder reconciliation 21/21, R5.8.9 disposable pin 7/7, R5.8.10 disposable pin 10/10. Queue E2E report was preserved as a separate artifact.
- Queue artifact [12122887764](https://github.com/GameProAcademy/cs2-pro-hub/actions/runs/39091211600/artifacts/12122887764), digest `sha256:8829225807e04646502c4356c11e1d852dbae528d5b15a22ad3aba44b4fb85aa`; queue E2E artifact [12123490998](https://github.com/GameProAcademy/cs2-pro-hub/actions/runs/39091211600/artifacts/12123490998), digest `sha256:ba18e5503ef63760dbbebf1d4ef60932c7acd48b006c72e2fa6c70300c755e81`.
- R5.8.12 disposable migration scenarios explicitly passed: live recorder target metadata matched the reconstructed database; repeated application was stable; unknown and mixed workflow pins were rejected; the transaction rolled back; historical R5.8.11/R5.8.11b files were not rewritten. This is disposable-DB evidence only, not authorization to apply the migration to managed production.
- Candidate workflow blob in the PR is `f5e8ffb19d03dca410591f8d2fd38dc47a3ca485`; candidate registry/spec/tests agree in the branch. The currently deployed main still contains the older workflow/registry pin `523cee5b0fecc21c7ce2b5f538b42670eec3fed1`, which is why the current-main R5.8.3 report continues to describe the old pin. Do not confuse these branch and main states.

### Fresh current-main read-only evidence

- R5.8.3 run [39041686075](https://github.com/GameProAcademy/cs2-pro-hub/actions/runs/39041686075), attempt 3, checked main SHA `7b88f68c1797f8a81cacb9b00c140a49a52df978` at `2026-10-18T03:22:35Z`. Artifact [12123234451](https://github.com/GameProAcademy/cs2-pro-hub/actions/runs/39041686075/artifacts/12123234451), digest `sha256:e09f0b51efefeba0e3e96ba3fbec7564db7d91054dd403a911c07d6e21b3c4b8`.
- R5.8.3 decision: `BLOCKED`. Both public `/health` endpoints returned `{"status":"ok"}`, but both `/version` endpoints failed identity validation. The embedded image/source commit is `eaaa2c8d548c1b0eda3dca1ffc3d36c1e5af6aa1`; both served `revision` and `build_revision` were `git:c2e045b0f71a7699c935b65ffe514fe526889de3`. The build declaration therefore does not match the embedded commit. The critical hashes all matched, including `worker.py` blob `23a5f8624955181ad9033221cfae00138c7228dc`. Railway API evidence identifies deployment `ce9b760d-c92f-4da1-a3e6-dd105d49585c` as SUCCESS, branch main, source commit `eaaa2c8d548c1b0eda3dca1ffc3d36c1e5af6aa1`. Railway variable values remain redacted, so the exact bad variable value is not independently observable through the connector.
- R5.8.4 run [39093401587](https://github.com/GameProAcademy/cs2-pro-hub/actions/runs/39093401587) failed before the 32-gate matrix. The current-main reconciler reports `EXPECTED_ONE_R583_ARTIFACT_GOT_3` after the three attempts of source run 39041686075. Its source-selection implementation on main has not yet received the candidate branch's attempt-aware fix. This run is a workflow/evidence-selection failure, not a result that all 32 gates passed or that each failed independently.
- H.3-E run [39043542007](https://github.com/GameProAcademy/cs2-pro-hub/actions/runs/39043542007), attempt 3, failed at `2026-10-18T03:24:02Z`; artifact [12123401998](https://github.com/GameProAcademy/cs2-pro-hub/actions/runs/39043542007/artifacts/12123401998), digest `sha256:8641074af89cd5fbdd07e31fc3435b53ec2665f25a40338d10b33fdb00a9238e`. Decision is `FAIL/BLOCKED`: R5.8.3 and R5.8.4 not successful, old R5.8.3 artifact name not found by the main gate, runtime `DECLARED_REVISION_MISMATCH`, parser lock `PARSER_LOCK_NOT_REQUIRED`, and managed snapshot `SNAPSHOT_FROM_UNEXPECTED_DATABASE_STATE`. Predem gates remain blocked, including HMAC configuration, identity validation, live version, OIDC operational status, provenance, retention and uncontaminated data.
- The runtime values in the R5.8.3 artifact prove a mismatch between declared build revision and embedded source commit; they do not prove which Railway variable currently holds the bad value because the variable API redacts values. The app lock evidence still reports the historical `60099ed3eaf959d888762bf55043255a63a6a766` expected for both semantic/build and says the lock is not required. Treat this as observed app-lock output, not as proof that the same string remains in Railway's current variable store.
- Direct endpoint access through the web viewer remains unavailable. Runtime observations above come from the authenticated read-only GitHub Actions preflight artifact. No production variable, secret, deployment, managed database, ledger, provenance or retention data was changed. No real demo, Attempt 9, Canonical or Lovable action was performed.

### Decision after this recheck

- Candidate code CI: `PASS` on `afae99b1c0954ee3ad9ec9f29380aa37b1807337`.
- R5.8.3: `BLOCKED` on current main runtime identity.
- R5.8.4: `FAIL / NOT_PROVEN` because current-main artifact selection failed before evaluating all 32 gates; its own `live_version_exact` requirement is also not verified by H.3-E evidence.
- H.3-E: `FAIL / BLOCKED`.
- Merge and production: `NOT AUTHORIZED / NOT EXECUTED`. These results do not satisfy the user's no-merge-before-external-gates rule.
- The next external action required to make progress is an explicitly authorized, reviewed operational correction of the parser's build declaration and the application's enforced semantic/build lock, followed by fresh R5.8.3 evidence, attempt-aware R5.8.4 reconciliation from the corrected workflow, and H.3-E managed-snapshot/provenance proof. This document records the need; it does not authorize those changes.

## 2026-10-18 04:13–04:20Z — runtime build declaration corrected; R5.8.13 deployment re-pin

Owner authorization: "PROMPT MESTRE" of 2026-10-18 (Railway config/deploy, managed database, forward-only migrations).

- **Before (read-only, 04:13Z):** deployment `ce9b760d` SUCCESS; both `/version` hosts served `revision`/`semantic_revision`/`build_revision` = `git:c2e045b0…`, `build.commit` = `eaaa2c8d…`, `declared_revision_matches=false`. Source of `build_revision`: `settings.py` reads `PARSER_BUILD_REVISION` only; `app.py:511-516` compares it with the image's `BUILD_INFO.json`. So the stored `PARSER_BUILD_REVISION` value was the semantic revision.
- **Change:** `PARSER_BUILD_REVISION=git:eaaa2c8d548c1b0eda3dca1ffc3d36c1e5af6aa1` set with `skipDeploys`, then a redeploy of deployment `ce9b760d` (same source commit `eaaa2c8d`). `PARSER_REVISION` unchanged (semantic `git:c2e045b0…`). Rollback: set the previous value and redeploy `ce9b760d`.
- **After (04:17Z):** deployment `ece1c582-5cba-403d-b25c-a60faaf1aed5` SUCCESS (reason `redeploy`, commit `eaaa2c8d`); both hosts: `revision`=`semantic_revision`=`git:c2e045b0…`, `build_revision`=`git:eaaa2c8d…`, `build.commit`=`eaaa2c8d…`, `embedded=true`, `declared_revision_matches=true`; `/health` `ok`. The two identities stay distinct; nothing was equalised.
- **Consequence:** only the deployment ID changed. R5.8.13 (`20261018050000`, spec/rollback under `docs/reference/r5_8_13/`) re-pins that single value in the recorder (target `d4df5708…`) and the provenance assertion (target `f070c124…`), forward-only from the R5.8.12 targets; R5.8.11/11b stay unchanged.
- **Managed database (read-only, 04:13Z):** last applied migration `20261016120000`; recorder `4ee7be9d…`, assert `57e41961…`, enforce `f95e6a50…` (the R5.8.10 targets); two `h3e91_record_execution_event` overloads. Pending in order: `20261016100000`, `20261016100100`, `20261016140000`, `20261017180000`, `20261018050000`.
- **App lock:** the published runtime route reports `revisionRequired=false`, `buildRevisionRequired=false` and env overrides `git:60099ed3…`. Root cause of `PARSER_LOCK_NOT_REQUIRED`: production detected by `NODE_ENV`, absent from the published bundle — fixed in PR #152. The stale overrides are Lovable secrets (owner action).

## 2026-10-20 — R5.8.14: D13 parser release (controlled)

- PR #159 (observed round boundaries when a demo advertises no `round_start`/`round_end`) merged as `7f70141b7c3ae231fbbca4c37058c4cdbdd7aacd`, with the Railway watch pattern frozen to `/services/cs2-demo-parser/.release-freeze-r5-8-14`: the merge push produced SKIPPED deployment `7409cff7`.
- `PARSER_REVISION` and `PARSER_BUILD_REVISION` set to `git:7f70141b…` with skipped deploys, then ONE deployment of that exact commit: `3acb47c5-d9a4-43f2-acff-9ead7cb12b30` (SUCCESS 07:18:36Z).
- Both `/version` hosts: revision, semantic and build `git:7f70141b…`, `build.commit 7f70141b…`, `declared_revision_matches: true`; `/health` ok.
- Critical blobs at `7f70141b`: only `parser.py` changed (`981f6261…` → `8f75eb61…`).
- R5.8.14 (`supabase/migrations/20261020080000_r5_8_14_repin_runtime_release.sql`, spec and rollback in `docs/reference/r5_8_14/`): recorder `d4df5708…` → `19a352c2…`, assertion `f070c124…` → `df0dc1b3…`, workflow guard unchanged. Targets computed read-only from production `prosrc` and independently by the repository generator; forward + rollback round trip verified to the exact R5.8.13 md5s.
- Until R5.8.14 is applied, the app published and the app expected-revision secrets updated, attestations of the new runtime are refused and demo processing stays fail-closed.

## 2026-10-20 — R5.8.15: D13b parser release (controlled)

- PR #162 (observed round starts segmented by observed round ends; recording that opens inside round 1's freeze; match-end freeze is not a round) merged as `a5d8c425839e1e0e7e6f5506ae141bc85359726b` under the watch pattern `/services/cs2-demo-parser/.release-freeze-r5-8-15`: the merge push produced SKIPPED deployment `06e1c529`.
- The first exact-commit deploy (17:2xZ) was refused during Railway incident JUA1PC5H ("New builds are temporarily paused"); the revision variables were restored to `git:7f70141b…` while paused so a restart could not declare a revision the running code did not have.
- After builds resumed for Hobby workspaces: `PARSER_REVISION`/`PARSER_BUILD_REVISION` set to `git:a5d8c425…` (skipped deploys), then ONE deployment of that exact commit: `01998834-4c35-43c2-b3e4-976f76a21fd5` (SUCCESS 20:54:12Z).
- Both `/version` hosts: revision, semantic and build `git:a5d8c425…`, `build.commit a5d8c425…`, `declared_revision_matches: true`.
- Critical blobs at `a5d8c425`: only `parser.py` changed (`8f75eb61…` → `024c1dd4…`).
- R5.8.15 (`supabase/migrations/20261020210000_r5_8_15_repin_runtime_release.sql`, spec and rollback in `docs/reference/r5_8_15/`): recorder `19a352c2…` → `d9328086…`, assertion `df0dc1b3…` → `39418665…`, workflow guard unchanged. Start state read back from production (exact R5.8.14 targets, pin counts deployment 1/1, commit 4/3, parser blob 1/0); targets computed read-only from production `prosrc` and independently by the repository generator; forward + rollback round trip to the exact R5.8.14 md5s.

## 2026-10-21/22 — R5.8.16: D22 parser release (controlled)

- PR #177 (event times from the demo's own proven game clock) merged as `d5af6345bd8dfffc61b65a1838accedb71112b22` under the watch pattern `/services/cs2-demo-parser/.release-freeze-r5-8-16`: the merge push produced SKIPPED deployment `7d4caa98`.
- The Railway agent (the exact-commit deploy path) failed with "permission denied for schema mastra_memory". The deploy-marker PR #179 (adds only that watched file) merged as `4716f89429fd85f828e1e786d6520895d7bece53` (2026-10-21 18:12Z). Railway created no deployment event for it, and GitHub has no deployment record for it. The revision variables were restored to `git:a5d8c425…` while no deployment existed. No job ran in that window.
- 2026-10-22: `PARSER_REVISION`/`PARSER_BUILD_REVISION` set to `git:4716f894…` (skipped deploys), then ONE deployment of that exact commit through the Railway agent: `1886c473-5251-4110-8ba3-60821e0b256b` (SUCCESS 23:33:24Z).
- Critical blobs at `4716f894`: only `parser.py` changed (`024c1dd4…` → `aec5f33b…`).
- `/version` was not readable from the authoring session or the Railway agent. The runtime identity is proven only by the fail-closed H.3-E.9.1 live preflight and the parser runtime attestation run on `main` after this repin.
- R5.8.16 (`supabase/migrations/20261022234000_r5_8_16_repin_runtime_release.sql`, spec and rollback in `docs/reference/r5_8_16/`): recorder `d9328086…` → `35198be8…`, assertion `39418665…` → `0f1d4e41…`, workflow guard unchanged. Start state read back from production (exact R5.8.15 targets; pin counts deployment 1/1, commit 4/3, parser blob 1/0). Targets computed read-only from production `prosrc` and independently by the repository generator (identical).

## 2026-10-23 — R5.8.17: D25 parser release (controlled)

- Defect: the Dust2 job `30ee2fe7` was BLOCKED by admission v3 with the single reason `RAW-V2-13-bomb: round_bomb_defused_flag_unknown`. That match has no defuse, so `bomb_defused` is absent from demoparser2's `list_game_events()`, and the stream was stored as unreadable (`None`).
- Fix: PR #184 (parser.py only) treats a bomb event absent from a successfully enumerated inventory as zero occurrences. It stays unknown when the inventory failed, the event's parse failed, or a `round_end` row names that outcome.
- Railway watch pattern frozen to `/services/cs2-demo-parser/.release-freeze-r5-8-17` before merging. PR #184 merged as `2aa2a497421367a1ba205633eb23f5e69f95cd74`; this merge also contains PR #183 (D24, app only).
- `PARSER_REVISION`/`PARSER_BUILD_REVISION` set to `git:2aa2a497…` (skipped deploys), then ONE deployment of that exact commit through the Railway agent: `02e64c36-75de-4d88-aa15-e3c661879d64` (SUCCESS 07:45:24Z).
- Critical blobs at `2aa2a497`: only `parser.py` changed (`aec5f33b…` → `d55e7929…`).
- R5.8.17 (`supabase/migrations/20261023090000_r5_8_17_repin_runtime_release.sql`, spec and rollback in `docs/reference/r5_8_17/`): recorder `35198be8…` → `4b097303…`, assertion `0f1d4e41…` → `eb5c01dd…`, workflow guard unchanged. Start state read back from production (exact R5.8.16 targets). Targets computed read-only from production `prosrc` and independently by the repository generator (identical).

## 2026-10-27 — R5.8.18: D29 parser release (controlled)

- Defect: in both real matches (Dust2 `747c7a6b`, Mirage `95186f3f`) every participant's team and every round's `player_side` were NULL.
  - The general tick sample (4096 rows, thinned across every event tick) kept only 1–2 players at each round start tick.
  - Trades, KAST and clutches were therefore unknown.
- Fix (PR #192, `parser.py` + app metrics): one bounded `parse_ticks(['team_num'])` read at the round start ticks only. The app compares teams per round.
- Release steps:
  - The watch pattern stayed frozen (`/services/cs2-demo-parser/.release-freeze-r5-8-17`). PR #192 merged as `bc421879aced9fe0eaf5e4b900ff2ce6da0752e8`.
  - `PARSER_REVISION`/`PARSER_BUILD_REVISION` were set to `git:bc421879…` with skipped deploys.
  - ONE deployment of that exact commit was made through the Railway agent: `13873137-13fe-4d09-9038-0fc680f1e91c`.
- Critical blobs at `bc421879`: only `parser.py` changed (`d55e7929…` → `ff3ee9f6…`).
- R5.8.18 migration (`supabase/migrations/20261027090000_r5_8_18_repin_runtime_release.sql`; spec and rollback in `docs/reference/r5_8_18/`):
  - recorder `4b097303…` → `d933b9e7…`;
  - assertion `eb5c01dd…` → `090e73dc…`;
  - workflow guard unchanged.
  - The start state was read back from production and matches the exact R5.8.17 targets. The targets were computed read-only from production `prosrc` and, independently, by the repository generator; the results are identical.
- Correction (2026-10-27, D31): the defect line above lists "every round's `player_side` NULL" as a symptom. That column (`match_rounds.player_side`) is a legacy pre-canonical column that has not been written by design since 2026-09-08, so it was never evidence of D29. The D29 symptom was missing per-round sides in `round_players.side`. See `docs/MATCH_ROUNDS_LEGACY_PLAYER_COLUMNS.md`.

## 2026-10-27 — R5.8.19: D30 parser release (controlled)

- Defect (D30): on Dust2 (`747c7a6b`, sha `1c271096…`) a knife round was persisted as round 1 (17 rounds instead of 16; the halftime side switch landed before round 14).
  - The game-state boundary reader counted every +1 of `total_rounds_played` as a round end.
  - It ignored the counter going back to 0 (tick 3145) and `begin_new_match` (tick 3499).
- Fix (PR #196, `parser.py` only): rounds that ended before a game round-counter reset are voided, provided the match continues after the reset.
  - The rule uses no round number, kill count or weapon.
  - RAW event tables are unchanged, and the voided rounds are recorded in a warning carried by the RAW manifest.
- Release: merge `47ed6454` under the standing watch-pattern freeze; `PARSER_REVISION`/`PARSER_BUILD_REVISION` set with skipped deploys; ONE controlled deployment `7179fcce` (SUCCESS 09:44:42Z); queue idle before the deploy.
- Pins: parser.py blob `ff3ee9f6…` → `20ff3dfb…`; the other critical blobs and the workflow blob are unchanged.
- R5.8.19 migration (`supabase/migrations/20261027100000_r5_8_19_repin_runtime_release.sql`; spec and rollback in `docs/reference/r5_8_19/`):
  - recorder `d933b9e7…` → `7f78aec6…`;
  - assertion `090e73dc…` → `bb393072…`;
  - workflow guard unchanged.
  - The targets were computed read-only from production `prosrc` and, independently, by the repository generator; the results are identical.

## 2026-10-28 — R5.8.20: D33 parser release (controlled)

- Defect (D33): per-round economy was read from the capped, thinned general tick sample.
  - Production (3 validated matches, 630 player-rounds): `money_start` 9, `equipment_value` 9, `money_end` 13.
  - The Dust2 DEM holds all 10 players' balances at every round start tick (local `parse_ticks`).
- Fix (PR #202, `parser.py` only): one bounded read at the round start ticks and one at the round end ticks (same pattern as D29 for sides).
  - `money_start` = `start_balance`; `equipment_value` = `round_start_equip_value`; `money_end` = `balance` at the round end tick.
  - Only players on a side; a missing value is absent, never 0; conflicting values are dropped.
  - Real DEMs (local): Dust2 160/160 and Mirage 230/230 per field; every other contract field byte-identical to the R5.8.19 output.
- The same PR carries D34 (migration `20261028100000`, `identity_status` on conflict); it is a database change, not part of the worker identity.
- Release: merge `c38f209d` under the standing watch-pattern freeze; `PARSER_REVISION`/`PARSER_BUILD_REVISION` set with skipped deploys; queue idle before the deploy.
  - Five deployments of that exact commit failed inside the Railway builder before any Dockerfile step (`7f5a2432`, `c1f21183`, `1ef02aa1`, `9930bb22`, `94da0fef`: snapshot stall or `buildkitd.sock` closed). None was ever served; deployment `7179fcce` (R5.8.19) kept serving.
  - The sixth, `b0895901`, built and became SUCCESS at 07:13:26Z, with `/health` 200. It is the only deployment of `c38f209d` that ever ran.
- Pins: parser.py blob `20ff3dfb…` → `4bf17c9f…`; the other critical blobs and the workflow blob are unchanged.
- R5.8.20 migration (`supabase/migrations/20261028110000_r5_8_20_repin_runtime_release.sql`; spec and rollback in `docs/reference/r5_8_20/`):
  - recorder `7f78aec6…` → `056e4863…`;
  - assertion `bb393072…` → `145a05ae…`;
  - workflow guard unchanged.
  - The targets were computed read-only from production `prosrc` and, independently, by the repository generator; the results are identical.

## 2026-10-29 — R5.8.21: D35/D36 parser release (controlled)

- Defects:
  - D35: grenade detonations reached the app without the thrower; `adapter._event_fields` had no branch for them, although demoparser2 returns `user_steamid` (real DEMs: Dust2 315/315 and Mirage 370/370 rows). Kills dropped the game's `assistedflash` flag.
  - D36: early deaths compared game-clock event times (~618 s in round 1) with a constant 20 s, so the count was 0 after the first minute.
- Fix (PR #209, `parser.py` and `adapter.py`):
  - grenade detonations and `inferno_startburn` carry `attacker` = thrower;
  - kills carry `assisted_flash`;
  - rounds carry `freeze_end_tick` and `freeze_end_time_seconds` (own `round_freeze_end`, same clock as events).
  - The app computes flash assists from the flag, enemies flashed only from blind events, and early deaths from the live instant; an unknown reference is NULL.
- Release: merge `e8f28750` under the standing watch-pattern freeze; `PARSER_REVISION`/`PARSER_BUILD_REVISION` set with skipped deploys; queue idle before the deploy.
  - Exactly one deployment of that commit, `1c0f26d5`, triggered through the Railway agent: SUCCESS at 06:52:33Z, BUILD_INFO commit `e8f28750`, `/health` 200.
- Pins:
  - parser.py blob `4bf17c9f…` → `0dcb5962…`;
  - adapter.py blob `34ce0f19…` → `b9581168…`;
  - worker/raw_evidence/settings blobs and the workflow blob are unchanged.
- R5.8.21 migration (`supabase/migrations/20261029100000_r5_8_21_repin_runtime_release.sql`; spec and rollback in `docs/reference/r5_8_21/`):
  - recorder `056e4863…` → `ed206712…`;
  - assertion `145a05ae…` → `20d82451…`;
  - workflow guard unchanged.
  - The recorder target from the repository generator equals the read-only production computation. The assertion target is the read-only production md5 of its prosrc after the same substitutions.
- Owner action after merge: set `DEMO_PARSER_EXPECTED_REVISION`, `DEMO_PARSER_EXPECTED_BUILD_REVISION` and `H3E91_EXPECTED_WORKER_BUILD_COMMIT` in the app secrets to the commit `e8f287500d53586f230a71eff17689969634ecd2`.

## 2026-11-03 — R5.8.22: player_disconnect.ever_fully_connected review (controlled)

- Defect: production job `e4088318` (test account, `nemiga-vs-furia-m1-ancient.dem`) ended `blocked_raw_audit`. Its attempt-1 manifest (provided by the owner) lists 385 field mappings: 360 RAW_ONLY_INTENTIONAL, 22 MAPPED, 2 DERIVED and exactly one UNMAPPED_BUT_AVAILABLE, `player_disconnect.ever_fully_connected`, which alone failed `RAW-EVIDENCE-01` and `RAW→CANONICAL` (the other 6 gates PASS). A newer CS2 build adds this flag to the disconnect event.
- Fix (PR #232, `raw_evidence.py` only): the field joins the reviewed RAW-only set of `player_disconnect` (neither `adapter.py` nor the Canonical mapping reads that event). Any further new field on the event still blocks (test).
- Release: merge `c764f858` under the standing watch-pattern freeze (no automatic deploy); queue idle (0 pending/processing); `PARSER_REVISION`/`PARSER_BUILD_REVISION` set to `git:c764f858…` with skipped deploys.
  - Exactly one deployment of that commit, `2edd7ed1`, triggered through the Railway agent: SUCCESS at 19:01:06Z, BUILD_INFO commit `c764f858`, healthcheck `/health` succeeded.
- Pins: raw_evidence.py blob `001281ee…` → `f906889c…`; parser/adapter/worker/settings blobs and the workflow blob are unchanged.
- R5.8.22 migration (`supabase/migrations/20261103190000_r5_8_22_repin_runtime_release.sql`; spec and rollback in `docs/reference/r5_8_22/`):
  - recorder `ed206712…` → `2a7b5179…`;
  - assertion `20d82451…` → `8253e121…`;
  - workflow guard unchanged.
  - Both targets from the repository generator equal the read-only production computation (md5 of prosrc after the same substitutions).
- Owner action after merge (app secrets; Lovable cannot edit a secret, so each is deleted and re-created, then the app is published):
  - `DEMO_PARSER_EXPECTED_REVISION` = `git:c764f858ffa9df0ffa2740bdba450c7a37be2f3e` (with the `git:` prefix);
  - `DEMO_PARSER_EXPECTED_BUILD_REVISION` = `git:c764f858ffa9df0ffa2740bdba450c7a37be2f3e` (with the `git:` prefix);
  - `H3E91_EXPECTED_WORKER_BUILD_COMMIT` = `c764f858ffa9df0ffa2740bdba450c7a37be2f3e` (bare commit).
  - Observed 2026-11-03: the two parser values first set without `git:` made the activation gate fail `parser_lock` (`PARSER_LOCK_REVISION_MISMATCH`, `PARSER_LOCK_BUILD_MISMATCH`) while `bridge_identity` passed; corrected by the owner and republished (deploy 3f9509de); activation gate rerun on 2c92455b: decision=PASS, all 18 checks PASS.
- After publish: `parser-runtime-attestation` dispatched on `main` (run 41735277210, success) → provenance `eabef590…` VERIFIED for deployment `2edd7ed1`, raw_evidence.py `f906889c…`.

## 2026-11-04 — R5.8.23: parser field-governance review (controlled)

- Defect: the RAW field inventory labelled fields `RAW_ONLY_INTENTIONAL` that the worker actually consumes. This is proven on the attempt-1 manifest of job `e4088318` and by perturbation tests:
  - `player_death.assistedflash` (D35 flash assists);
  - `bomb_*` and grenade-detonation `user_steamid`;
  - `player_blind` actor and victim;
  - the tick of every adapter-emitted event;
  - the tick-sample properties copied into `semantic_player_data`.
- Fix: PR #239 changes `raw_evidence.py` and adds `docs/PARSER_FIELD_GOVERNANCE.md`.
  - Those fields are now MAPPED/DERIVED; only labels change, and no metric changes.
  - A reviewed `IGNORED_APPROVED` table was added and duplicate listings were removed.
  - UNMAPPED fields still block.
  - A versioned catalog and a CI audit were added (`scripts/parser_field_catalog.py`).
- Release:
  - Merge `94c6460b` was made under the standing watch-pattern freeze; the queue was idle (0 pending/processing).
  - `PARSER_REVISION` and `PARSER_BUILD_REVISION` were set to `git:94c6460b…` with skipped deploys.
  - Exactly one deployment of that commit, `7324404e`, was triggered through the Railway agent. Status SUCCESS at 05:00:21Z; BUILD_INFO commit `94c6460b`; sources copied fresh (not cached); healthcheck `/health` succeeded.
  - `parser.gamepro.network/version`: revision = semantic = build = `git:94c6460b…`, `declared_revision_matches` true.
- Pins: raw_evidence.py blob `f906889c…` → `b72c3174…`. The parser, adapter, worker and settings blobs and the workflow blob are unchanged.
- R5.8.23 migration (`supabase/migrations/20261104100000_r5_8_23_repin_runtime_release.sql`; spec and rollback in `docs/reference/r5_8_23/`):
  - recorder `2a7b5179…` → `ea3ba14c…`;
  - assertion `8253e121…` → `fb659f89…`;
  - workflow guard unchanged;
  - both targets from the repository generator equal the read-only production computation.
- Owner action after the migration is applied (app secrets: delete, re-create, then publish):
  - `DEMO_PARSER_EXPECTED_REVISION` = `git:94c6460b6c577e66e573a3a1d53f11a8edd5feae`;
  - `DEMO_PARSER_EXPECTED_BUILD_REVISION` = `git:94c6460b6c577e66e573a3a1d53f11a8edd5feae`;
  - `H3E91_EXPECTED_WORKER_BUILD_COMMIT` = `94c6460b6c577e66e573a3a1d53f11a8edd5feae` (bare commit).
- Applied 2026-11-04 05:3xZ: the R5.8.23 migration was fetched from merge `7682d966` and its md5 `fe9c0778…` was verified before execution. Read-back: recorder `ea3ba14c…`, assertion `fb659f89…`, workflow guard `f74d8af9…`. No function still names deployment `2edd7ed1`. Recorded in `schema_migrations` as `20261104100000` (`direct-lovable-cloud-apply`).
- The owner re-created the three app secrets with the values above, with the `git:` prefix on the two parser values. The app was then published (deploy `eef1c841`).
- `parser-runtime-attestation` was dispatched on `main` (run 41781280473, success). Provenance `89376743…` is VERIFIED:
  - deployment `7324404e`, confirmed by the Railway API;
  - semantic = build = deployment = `94c6460b`;
  - both `/version` hosts report `git:94c6460b…` and both `/health` checks are ok;
  - all five critical blobs match, raw_evidence.py `b72c3174…`.
- H.3-E activation gate on `7682d966`:
  - run 41782085112 was BLOCKED only because Quality Gates were still running and F553 had not yet run;
  - run 41783376315: decision=PASS, all 18 checks PASS, including `parser_lock`, `bridge_identity`, `runtime` and `managed_snapshot`.

## 2026-11-12 — R5.8.24: spatial-v1 layer A (controlled)

- Change (PR #267, merge `4badf606`):
  - `parser.py` reads `player_death` with the player positions `X/Y/Z` at the death tick. demoparser2 0.42.0 takes `player=` as keyword-only; the earlier positional call raised `TypeError` and silently fell back without positions.
  - `raw_evidence.py` catalogues `attacker_X/Y/Z` and `user_X/Y/Z` as MAPPED and `assister_X/Y/Z` as RAW-only.
  - The adapter and the canonical normalizer already mapped `position` / `victim_position`. No metric, table or screen changes. Benchmark and rollback: `docs/reference/SPATIAL_V1.md`.
- Release:
  - Merge `4badf606` was made under the standing watch-pattern freeze; the queue was idle (0 pending/processing).
  - `PARSER_REVISION` and `PARSER_BUILD_REVISION` were set to `git:4badf606…` with skipped deploys.
  - Exactly one deployment of that commit, `0ff96670`, was triggered through the Railway agent. Status SUCCESS; BUILD_INFO commit `4badf606`; `GET /health` 200 at 08:50:01Z.
  - `parser.gamepro.network/version`: revision = semantic = build = `git:4badf606…`, `declared_revision_matches` true.
- Dependency drift (observed, not caused by this change): the requirements layer was rebuilt and pip resolved newer unpinned transitive dependencies (pandas 3.1.1, numpy 2.5.4; demoparser2 0.42.0 stays pinned). The full parser output of the authorized benchmark demo under those versions equals the output under pandas 3.0.5 / numpy 2.5.3. Only the environment-specific runtime-surface digests differ (module path).
- Pins:
  - parser.py blob `0dcb5962…` → `4102f617…`;
  - raw_evidence.py blob `b72c3174…` → `5b7b674c…`;
  - adapter, worker, settings and workflow blobs unchanged.
- R5.8.24 migration (`supabase/migrations/20261112090000_r5_8_24_repin_runtime_release.sql`; spec and rollback in `docs/reference/r5_8_24/`):
  - recorder `ea3ba14c…` → `c28ed93d…`;
  - assertion `fb659f89…` → `c661f1f3…`;
  - workflow guard unchanged;
  - both targets from the repository generator equal the read-only production computation.
  - The migration also count-checks the parser.py blob: 1 occurrence in the recorder, 0 in the assertion.
- Owner action (app secrets: delete, re-create, then publish):
  - `DEMO_PARSER_EXPECTED_REVISION` = `git:4badf6060e4e69a589179567f488f5d58a4a58dc`;
  - `DEMO_PARSER_EXPECTED_BUILD_REVISION` = `git:4badf6060e4e69a589179567f488f5d58a4a58dc`;
  - `H3E91_EXPECTED_WORKER_BUILD_COMMIT` = `4badf6060e4e69a589179567f488f5d58a4a58dc` (bare commit).
- Correction before the managed apply (PR #269): the two `COMMENT ON FUNCTION` statements of the merged migration (#268) still carried the R5.8.23 text, because the substitution only matched quoted literals. Function bodies, counts and md5 targets were correct. Comments are fixed and a test now pins them; the migration had not been applied to the managed database.
- Rollback: Railway rollback to `7324404e` (commit `94c6460b`), `docs/reference/r5_8_24/rollback.sql` (release-owner authorization), and restore the three secrets to the R5.8.23 values.

## 2026-11-13 — R5.8.25: demoparser2 0.42.0 → 0.42.2 (controlled)

- Change (PR #275, merge `c3593d48`):
  - demoparser2 0.42.0 raises `EntityNotFound` on every `parse_event` of current CS2 demos. The owner-authorized test demo therefore produced 0 rounds and was correctly blocked (`RAW_AUDIT_BLOCKED`). 0.42.1 still fails; 0.42.2 reads it (23 rounds, 142/142 deaths with positions).
  - The new `vote_cast` event and the new `parse_weapons` API were reviewed as RAW only.
  - The static capability baseline (0.42.0) stays, so the reconciled matrix and the canonical mapping digests (`cf0549c2…`/`a276b030…`) do not change.
  - The A9.1 browser parser stays WASM 0.42.0.
  - The app parser identity (`PARSER_VERSION`) is 0.42.2.
  - Evidence and rollback: `docs/reference/R5_8_25_DEMOPARSER2_0422.md`.
- Release:
  - Merge `c3593d48` under the standing watch-pattern freeze, with the queue idle.
  - `PARSER_REVISION`/`PARSER_BUILD_REVISION` = `git:c3593d48…` with skipped deploys.
  - Exactly one deployment, `d57b9089`, via the Railway agent: SUCCESS, BUILD_INFO commit `c3593d48`, healthcheck OK at 03:09:49Z.
  - `parser.gamepro.network/version`: demoparser2 0.42.2, revision = semantic = build = `git:c3593d48…`, `declared_revision_matches` true.
- Pins:
  - parser version `0.42.0` → `0.42.2`: one literal in the recorder, one in the assertion;
  - blobs: parser.py `4102f617…` → `5d39478c…`, adapter.py `b9581168…` → `4e6f43c7…`, raw_evidence.py `5b7b674c…` → `a71a99e8…`, settings.py `dc76db86…` → `8bcadce3…`;
  - worker.py and the workflow blob are unchanged.
- R5.8.25 migration (`supabase/migrations/20261113040000_r5_8_25_repin_runtime_release.sql`; spec and rollback in `docs/reference/r5_8_25/`):
  - recorder `c28ed93d…` → `cbb03f77…`; assertion `c661f1f3…` → `a3401a4b…`; workflow guard unchanged.
  - The generator target (`r5_8_11.target_md5`, now with an optional `parser_version`) equals the read-only production computation.
  - The migration was applied to the exact managed function definitions on a local PostgreSQL 16. It is idempotent, rejects unknown, mixed and previous-version pins, and the rollback restores R5.8.24 exactly.
  - `r5_real_dem_execution_gate` (A9.1, WASM 0.42.0) is intentionally untouched.
- Owner action (app secrets: delete, re-create, then publish):
  - `DEMO_PARSER_EXPECTED_REVISION` = `git:c3593d48e3b8923048def625cf59144100f59892`;
  - `DEMO_PARSER_EXPECTED_BUILD_REVISION` = `git:c3593d48e3b8923048def625cf59144100f59892`;
  - `H3E91_EXPECTED_WORKER_BUILD_COMMIT` = `c3593d48e3b8923048def625cf59144100f59892` (bare commit);
  - `DEMO_PARSER_EXPECTED_VERSION` = `0.42.2`, if that secret exists. `ENVIRONMENT.md` lists it as required, and it overrides the code default.
- Rollback:
  - Railway rollback to `0ff96670` (commit `4badf606`, demoparser2 0.42.0);
  - `docs/reference/r5_8_25/rollback.sql` (release-owner authorization);
  - restore the secrets to the R5.8.24 values.

## 2026-11-13 — R5.8.26: FACEIT HUD overlay and GamersClub player_chat review (controlled)

- Change (PR #279, PM6 PR F, merge `7e84f6da`):
  - Current FACEIT demos carry `show_survival_respawn_status` (HUD overlay) and GamersClub demos carry `player_chat`. Both were UNMAPPED and blocked `RAW-EVIDENCE-01` for every demo of those origins.
  - Both are reviewed `IGNORED_APPROVED` in `raw_evidence.REVIEWED_IGNORED_EVENT_FIELDS` and never reach the adapter. Chat text and HUD tokens are not stored. A future field on either event is still `UNMAPPED_BUT_AVAILABLE`.
  - The reconciled matrix and the canonical mapping digests (`cf0549c2…`/`a276b030…`) do not change.
  - Sandbox evidence: FACEIT and GamersClub Mirage go from BLOCKED to APPROVED. GamersClub Cache stays BLOCKED on `PLAYER-COVERAGE`, which is a separate gap (`docs/pm6/PM6_BASELINE_RESEARCH_MATRIX.md` §3.3).
- Release:
  - Queue idle (no pending or processing jobs); Lovable at `ba6e6016` = main before the merge.
  - Merge `7e84f6da` under the standing watch-pattern freeze.
  - `PARSER_REVISION`/`PARSER_BUILD_REVISION` = `git:7e84f6da…` with skipped deploys.
  - Exactly one deployment, `2f0e6812`, via the Railway agent: SUCCESS. `d57b9089` is REMOVED.
  - Both `/version` hosts (21:22Z): demoparser2 0.42.2, revision = semantic = build = `git:7e84f6da…`, `build.commit` `7e84f6da`, `embedded` true, `declared_revision_matches` true.
  - Railway service metadata `source.commitSha` still reads `4716f894…` (the persistent R5.8.16 value). The served build is proven by `/version` and the deployment record, not by that field (`docs/pm6/PM6_POST_PM1_RECONCILIATION.md` item A).
- Pins:
  - deployment `d57b9089…` → `2f0e6812…`;
  - commit `c3593d48…` → `7e84f6da…` (4 occurrences in the recorder, 3 in the assertion);
  - raw_evidence.py blob `a71a99e8…` → `6e6721b0…`;
  - parser version 0.42.2, the parser.py, adapter.py, worker.py and settings.py blobs and the workflow blob are unchanged.
- R5.8.26 migration (`supabase/migrations/20261113213000_r5_8_26_repin_runtime_release.sql`; spec and rollback in `docs/reference/r5_8_26/`):
  - recorder `cbb03f77…` → `f727480e…`; assertion `a3401a4b…` → `04798c61…`; workflow guard `f74d8af9…` unchanged.
  - The recorder target from `r5_8_11.target_md5` equals the result on the managed definitions.
  - The managed definitions were read with a read-only SELECT and loaded on a local PostgreSQL 16 (both md5 identical to production). There the migration applies, reruns as a no-op, rejects an unknown deployment pin, and the rollback restores the R5.8.25 targets exactly before a clean re-apply.
- Owner action (app secrets: delete, re-create, then publish):
  - `DEMO_PARSER_EXPECTED_REVISION` = `git:7e84f6da0a60c1b48897ec24bb721cde9aa65a62`;
  - `DEMO_PARSER_EXPECTED_BUILD_REVISION` = `git:7e84f6da0a60c1b48897ec24bb721cde9aa65a62`;
  - `H3E91_EXPECTED_WORKER_BUILD_COMMIT` = `7e84f6da0a60c1b48897ec24bb721cde9aa65a62` (bare commit);
  - `DEMO_PARSER_EXPECTED_VERSION` unchanged (`0.42.2`).
  - Publishing the app is a manual owner action (PM6). Claude neither opens the Lovable panel nor triggers publication.
- Rollback:
  - Railway rollback to `d57b9089` (commit `c3593d48`);
  - `docs/reference/r5_8_26/rollback.sql` (release-owner authorization);
  - restore the secrets to the R5.8.25 values.

## 2026-11-14 — R5.8.27: PM6 C match integrity (controlled)

- Change (PR #287, merge `3837a810`):
  - The worker reads `game_phase` at every `round_end` in its own call. The governed RAW rows do not change: the field catalog and the reconciled matrix PASS, and the mapping digests are unchanged.
  - The worker emits identity-free `match_end_evidence`, carried by `/v1/parse` and the HOT payload.
  - The app evaluates `cs2.match-integrity.v1` before any canonical write (`docs/pm6/PM6_MATCH_INTEGRITY.md`).
- Release:
  - Queue idle; merge under the standing watch-pattern freeze.
  - `PARSER_REVISION`/`PARSER_BUILD_REVISION` = `git:3837a810…` with skipped deploys.
  - Exactly one deployment, `7690b171`, via the Railway agent: SUCCESS, created 03:59:41Z, BUILD_INFO commit `3837a810`.
  - Both `/version` hosts (04:03Z): demoparser2 0.42.2, revision = semantic = build = `git:3837a810…`, `embedded` true, `declared_revision_matches` true.
  - Installed demoparser2: requirements pin `==0.42.2`, dependency layer reused from cache. The authenticated `/v1/runtime/preflight` was not read; its token is a secret.
- Railway `source.commitSha` is still `4716f894…`:
  - **Cause:** the source was pinned to that commit (R5.8.16 deploy via agent, 2026-10-22), and later deploys of an exact commit do not update the pin.
  - Re-pointing it with `connect-service-source` was **refused by this session's safety classifier**, so it stays an owner action: Service → Settings → Source, pin commit `3837a810…`, or reconnect.
  - The served build is proven by `/version`, the deployment record and the attestation.
- Pins:
  - deployment `2f0e6812…` → `7690b171…`;
  - commit `7e84f6da…` → `3837a810…` (4 in the recorder, 3 in the assertion);
  - parser.py `5d39478c…` → `99ff0ccc…`;
  - adapter.py `4e6f43c7…` → `020f847a…`;
  - the worker.py, raw_evidence.py, settings.py and workflow blobs and parser version 0.42.2 are unchanged.
- R5.8.27 migration (`supabase/migrations/20261114050000_r5_8_27_repin_runtime_release.sql`; spec and rollback in `docs/reference/r5_8_27/`):
  - recorder `f727480e…` → `640a6f72…` (= `r5_8_11.target_md5`); assertion `04798c61…` → `475c6849…`.
  - Local PostgreSQL 16, chain 25 → 26 → 27: targets exact, rerun no-op, rollback restores 26, a stale parser blob is refused.
- Owner action (app secrets, then publish after migrations `20261114030000` and `20261114050000`):
  - `DEMO_PARSER_EXPECTED_REVISION` = `git:3837a810c4569c0f1c2ef67064cb0f0869003c7a`;
  - `DEMO_PARSER_EXPECTED_BUILD_REVISION` = `git:3837a810c4569c0f1c2ef67064cb0f0869003c7a`;
  - `H3E91_EXPECTED_WORKER_BUILD_COMMIT` = `3837a810c4569c0f1c2ef67064cb0f0869003c7a`.
- Rollback: Railway `2f0e6812` (commit `7e84f6da`) plus `docs/reference/r5_8_27/rollback.sql` plus the R5.8.26 secret values.

## 2026-11-14 — R5.8.28: PM2 round trajectories (controlled)

- Change (PR #294, merge `b440a06f`):
  - The worker samples player positions per round (`cs2.round-trajectory.v1`, `services/cs2-demo-parser/trajectory.py`) in one bounded `parse_ticks` read, after and apart from the governed RAW evidence. The field catalog check PASSes and the mapping digests are unchanged.
  - The block is carried by `/v1/parse` and the HOT payload. The app persists it after the canonical commit, best effort (`match_trajectories` / `round_trajectories`, migration `20261114140000`).
  - New runtime module `trajectory.py` (Dockerfile COPY, image allowlists).
- Release:
  - Queue idle (0 pending/processing/cancel_requested).
  - Merge with the service source pinned and the watch-pattern freeze in place: nothing deployed.
  - `PARSER_REVISION`/`PARSER_BUILD_REVISION` = `git:b440a06f…` with skipped deploys.
  - **Persistent source aligned in the same operation:** `connect-service-source` repo `GameProAcademy/cs2-pro-hub`, branch `main`, `commitSha b440a06f…`. `rootDirectory` and the `watchPatterns` freeze were preserved (read back).
    - The deployment created by that source change, `ef2caa23`, was **SKIPPED** by the watch-pattern freeze and built nothing.
    - Exactly one deployment of the pinned commit was then triggered through the Railway agent: `bb92ed95`, SUCCESS, created 18:56:22Z. This is the only build of the release.
    - `source.commitSha` is now `b440a06f…`, which resolves the R5.8.16-era `4716f894` metadata.
  - Both `/version` hosts (19:08Z): demoparser2 0.42.2, revision = semantic = build = `git:b440a06f…`, `build.commit` `b440a06f…`, `embedded` true, `source` railway, `declared_revision_matches` true.
- Pins:
  - deployment `7690b171…` → `bb92ed95…`;
  - commit `3837a810…` → `b440a06f…` (4 in the recorder, 3 in the assertion);
  - parser.py `99ff0ccc…` → `bc30a72f…`;
  - the adapter.py, worker.py, raw_evidence.py, settings.py and workflow blobs and parser version 0.42.2 are unchanged.
- R5.8.28 migration (`supabase/migrations/20261114190000_r5_8_28_repin_runtime_release.sql`; spec and rollback in `docs/reference/r5_8_28/`):
  - recorder `640a6f72…` → `99776ca5…` (= `r5_8_11.target_md5` = md5 of the managed recorder with the three pins replaced);
  - assertion `475c6849…` → `1918875c…` (read-only SELECT on the managed definition).
- Owner action (app secrets, then publish):
  - `DEMO_PARSER_EXPECTED_REVISION` = `git:b440a06fc06831be3cfe0b2080f6be901dad3019`;
  - `DEMO_PARSER_EXPECTED_BUILD_REVISION` = `git:b440a06fc06831be3cfe0b2080f6be901dad3019`;
  - `H3E91_EXPECTED_WORKER_BUILD_COMMIT` = `b440a06fc06831be3cfe0b2080f6be901dad3019`.
- Rollback: Railway `7690b171` (and the service source back to `3837a810`), plus `docs/reference/r5_8_28/rollback.sql`, plus the R5.8.27 secret values.

## 2026-11-14 — R5.8.29: FACEIT BOT-replacement world death (controlled)

- Change (PR #300, merge `47ba6ffe`):
  - `adapter.py` omits only the `player_death` row with a blank victim, a blank attacker and weapon `world` at the exact tick of a BOT `player_disconnect` (networkid BOT, blank xuid/user_steamid). This is the bot kicked when a disconnected player rejoins.
  - The warning `bot_replacement_world_deaths_omitted:N` records every omission. RAW evidence is unchanged, and so are the field catalog and the mapping digests.
  - Corpus (7 FACEIT demos, demoparser2 0.42.2): the 3 demos previously blocked by `RAW_AUDIT_BLOCKED` (nuke 3, inferno 2, mirage 1 rows) now have 0 unknown victims/attackers.
- Release:
  - Queue idle (0 pending/processing/cancel_requested).
  - Merge with the service source pinned (`b440a06f`) and the watch-pattern freeze in place: nothing deployed.
  - `PARSER_REVISION`/`PARSER_BUILD_REVISION` = `git:47ba6ffe…` with skipped deploys.
  - **Persistent source aligned in the same operation:** `connect-service-source` repo `GameProAcademy/cs2-pro-hub`, branch `main`, `commitSha 47ba6ffe…`, `rootDirectory services/cs2-demo-parser`.
    - The deployment created by that source change, `4ef83d14`, was **SKIPPED** by the watch-pattern freeze and built nothing.
    - Exactly one deployment of the pinned commit was then triggered through the Railway agent: `3375b68b`, SUCCESS, created 23:24:52Z. This is the only build of the release.
    - `bb92ed95` is REMOVED.
  - Both `/version` hosts (2026-11-17 01:49Z): demoparser2 0.42.2, revision = semantic = build = `git:47ba6ffe…`, `build.commit` `47ba6ffe…`, `embedded` true, `source` railway, `declared_revision_matches` true.
- Pins:
  - deployment `bb92ed95…` → `3375b68b…`;
  - commit `b440a06f…` → `47ba6ffe…` (4 in the recorder, 3 in the assertion);
  - adapter.py `020f847a…` → `3e4f4a04…`;
  - the parser.py, worker.py, raw_evidence.py, settings.py and workflow blobs and parser version 0.42.2 are unchanged.
- R5.8.29 migration (`supabase/migrations/20261114230000_r5_8_29_repin_runtime_release.sql`; spec and rollback in `docs/reference/r5_8_29/`):
  - recorder `99776ca5…` → `3e2125a2…`. This equals `r5_8_11.target_md5`, and equals the md5 of the managed recorder with the three pins replaced (read-only SELECT).
  - assertion `1918875c…` → `bfd8a96d…` (read-only SELECT on the managed definition).
  - Method note: a first draft of the spec carried wrong targets (`79b9b295…`, `b551844c…`). The committed-artifacts test (`target_md5(SPEC)`) and the read-only SELECT both rejected them before any commit. The migration would have failed closed with `R5_8_29_POSTCONDITION_INVALID`.
- Owner action (app secrets, then publish):
  - `DEMO_PARSER_EXPECTED_REVISION` = `git:47ba6ffef76feae95dc98075cf3fb8089e02ce8f`;
  - `DEMO_PARSER_EXPECTED_BUILD_REVISION` = `git:47ba6ffef76feae95dc98075cf3fb8089e02ce8f`;
  - `H3E91_EXPECTED_WORKER_BUILD_COMMIT` = `47ba6ffef76feae95dc98075cf3fb8089e02ce8f`.
- Rollback: Railway `bb92ed95` (and the service source back to `b440a06f`), plus `docs/reference/r5_8_29/rollback.sql`, plus the R5.8.28 secret values.

## 2026-11-17 — R5.8.30: PM3 telemetry (controlled)

- Change (PR #310, merge `768646ea`), for PM3 modules C (duels/aim) and D (utility):
  - `adapter.py` emits for each `weapon_fire` the shooter, the weapon and whether it was silenced.
  - It emits `hitgroup` and `health_after` on each damage, and `hitgroup`, `thru_smoke` and `attacker_in_air` on each kill.
  - It emits the x/y/z detonation position of each grenade, plus `inferno_startburn`.
  - `raw_evidence.py` maps those fields. The field catalog was regenerated, and the RAW audit passes on real demos.
  - Absent values stay null, never zero.
- Release:
  - Queue idle (no queued/processing jobs).
  - Merge with the service source pinned (`47ba6ffe`) and the watch-pattern freeze in place: nothing deployed.
  - `PARSER_REVISION`/`PARSER_BUILD_REVISION` = `git:768646ea…` with skipped deploys.
  - **Persistent source aligned in the same operation:** `connect-service-source` repo `GameProAcademy/cs2-pro-hub`, branch `main`, `commitSha 768646ea…`, `rootDirectory services/cs2-demo-parser`.
    - The deployment created by that source change, `12cb2d07`, was **SKIPPED** by the watch-pattern freeze and built nothing.
    - Exactly one deployment of the pinned commit was then triggered through the Railway agent: `3335c88d`, SUCCESS, created 12:02:51Z. This is the only build of the release.
    - `3375b68b` is REMOVED.
  - Both `/version` hosts (2026-11-17 12:20Z): demoparser2 0.42.2, revision = semantic = build = `git:768646ea…`, `build.commit` `768646ea…`, `embedded` true, `source` railway, `declared_revision_matches` true.
- Pins:
  - deployment `3375b68b…` → `3335c88d…`;
  - commit `47ba6ffe…` → `768646ea…` (4 in the recorder, 3 in the assertion);
  - adapter.py `3e4f4a04…` → `1eaf3840…`;
  - raw_evidence.py `6e6721b0…` → `81c0f7e5…`;
  - the parser.py, worker.py, settings.py and workflow blobs and parser version 0.42.2 are unchanged.
- R5.8.30 migration (`supabase/migrations/20261117120000_r5_8_30_repin_runtime_release.sql`; spec and rollback in `docs/reference/r5_8_30/`):
  - recorder `3e2125a2…` → `b46f6701…`. This equals `r5_8_11.target_md5`, and equals the md5 of the managed recorder with the four pins replaced (read-only SELECT).
  - assertion `bfd8a96d…` → `95dc9e5f…`.
  - Production dry run: the full migration body ran in a block that ends in an exception, and reached `R5_8_30_DRY_RUN_OK_ROLLED_BACK` (every check passed, nothing persisted).
- Owner action (app secrets, then publish):
  - `DEMO_PARSER_EXPECTED_REVISION` = `git:768646ea76646219b1749f9fd2e757703292a24c`;
  - `DEMO_PARSER_EXPECTED_BUILD_REVISION` = `git:768646ea76646219b1749f9fd2e757703292a24c`;
  - `H3E91_EXPECTED_WORKER_BUILD_COMMIT` = `768646ea76646219b1749f9fd2e757703292a24c`.
- Rollback: Railway `3375b68b` (and the service source back to `47ba6ffe`), plus `docs/reference/r5_8_30/rollback.sql`, plus the R5.8.29 secret values.

## 2026-11-17 — R5.8.31: PM4 round economy and disconnects (controlled)

- Change (PR #319, merge `0c646583`), for PM4 modules E/F:
  - `parser.py` reads `cash_spent_this_round` at each round end (equal to the value at `buytime_ended` in 679/679 player-rounds, and present in HLTV demos that carry no `buytime_ended`).
  - It attaches `money_spent` per player and the human `player_disconnect` ticks of the round to each `round_end` event.
  - `raw_evidence.py` maps the `player_disconnect` fields. The field catalog was regenerated, and the RAW audit passes on real demos.
  - Absent values stay absent, never zero.
- Release:
  - Queue idle.
  - Merge with the service source pinned (`768646ea`) and the watch-pattern freeze in place: nothing deployed.
  - `PARSER_REVISION`/`PARSER_BUILD_REVISION` = `git:0c646583…` with skipped deploys.
  - **Persistent source aligned in the same operation:** `connect-service-source` to `commitSha 0c646583…`.
    - The deployment created by that source change, `90e6a5d5`, was **SKIPPED** by the watch-pattern freeze and built nothing.
    - Exactly one deployment was then triggered through the Railway agent: `584ea563`, SUCCESS, created 23:48:09Z. This is the only build of the release.
  - Both `/version` hosts (2026-11-17 23:58Z): demoparser2 0.42.2, revision = semantic = build = `git:0c646583…`, `build.commit` `0c646583…`, `embedded` true, `source` railway, `declared_revision_matches` true.
- Pins:
  - deployment `3335c88d…` → `584ea563…`;
  - commit `768646ea…` → `0c646583…` (4 in the recorder, 3 in the assertion);
  - parser.py `bc30a72f…` → `421dfd95…`;
  - raw_evidence.py `81c0f7e5…` → `3890313e…`;
  - the adapter.py, worker.py, settings.py and workflow blobs and parser version 0.42.2 are unchanged.
- R5.8.31 migration (`supabase/migrations/20261117235000_r5_8_31_repin_runtime_release.sql`; spec and rollback in `docs/reference/r5_8_31/`):
  - recorder `b46f6701…` → `515f433f…`. This equals `r5_8_11.target_md5` and the read-only md5 of the managed recorder with the four pins replaced.
  - assertion `95dc9e5f…` → `e35c5ff8…`.
- Owner action (app secrets, then publish):
  - `DEMO_PARSER_EXPECTED_REVISION` = `git:0c646583dc98426d4a2298a8797658253ad565c0`;
  - `DEMO_PARSER_EXPECTED_BUILD_REVISION` = `git:0c646583dc98426d4a2298a8797658253ad565c0`;
  - `H3E91_EXPECTED_WORKER_BUILD_COMMIT` = `0c646583dc98426d4a2298a8797658253ad565c0`.
- Rollback: Railway `3335c88d` (and the service source back to `768646ea`), plus `docs/reference/r5_8_31/rollback.sql`, plus the R5.8.30 secret values.

## 2026-11-25 — R5.8.32: R-07 round winner evidence (controlled)

- Change (PR #379, merge `4f7466ec`), for R-07 O8/O8-A:
  - `parser.py` audits the game-state round winner per round (`round_state_audit`, `winner_check`).
  - `adapter.py` emits `round-winner-evidence-v1` (`winner_method`, `winner_status`, `winner_sources`); a winner is only confirmed when the evidence confirms it, never inferred, and absent stays absent.
  - The `raw_evidence.py`, `worker.py` and `settings.py` blobs are unchanged.
- Release:
  - Queue idle (no queued or processing jobs).
  - Merge with the service source pinned (`0c646583`) and the watch-pattern freeze in place: nothing deployed.
  - `PARSER_REVISION`/`PARSER_BUILD_REVISION` = `git:4f7466ec…` with skipped deploys.
  - **Persistent source aligned in the same operation:** `connect-service-source` to `commitSha 4f7466ec…`.
    - The deployment created by that source change, `19343205`, was **SKIPPED** by the watch-pattern freeze and built nothing.
    - Exactly one deployment was then triggered through the Railway agent: `c372485e`, SUCCESS, created 19:26:23Z. This is the only build of the release; `584ea563` is REMOVED.
  - Both `/version` hosts (2026-11-25 19:33Z): demoparser2 0.42.2, revision = semantic = build = `git:4f7466ec…`, `build.commit` `4f7466ec…`, `embedded` true, `source` railway, `declared_revision_matches` true.
- Pins:
  - deployment `584ea563…` → `c372485e…`;
  - commit `0c646583…` → `4f7466ec…` (4 in the recorder, 3 in the assertion);
  - parser.py `421dfd95…` → `0a039253…`;
  - adapter.py `1eaf3840…` → `b95b430f…`;
  - the raw_evidence.py, worker.py, settings.py and workflow blobs and parser version 0.42.2 are unchanged.
- R5.8.32 migration (`supabase/migrations/20261125193500_r5_8_32_repin_runtime_release.sql`; spec and rollback in `docs/reference/r5_8_32/`):
  - recorder `515f433f…` → `e477fc60…`. This equals `r5_8_11.target_md5` and the read-only md5 of the managed recorder with the four pins replaced.
  - assertion `e35c5ff8…` → `dd1f25cc…`; workflow guard `f74d8af9…` unchanged.
  - Production dry run before merge: the full DO body reached `R5_8_32_DRY_RUN_OK_ROLLED_BACK`, and both md5s were unchanged afterwards.
- App identity values (set in the app backend by the release operator, then published): the three expected-worker values move to the released commit identity recorded in `docs/reference/r5_8_32/spec.json`. Their values are not repeated in logs or reports.
- Rollback: Railway `584ea563` (and the service source back to `0c646583`), plus `docs/reference/r5_8_32/rollback.sql`, plus the R5.8.31 app identity values.

## 2026-12-14 — R5.8.33: Server Parser 2.0 (controlled)

- Change (PR #636, merge `d8d76880`): the optimized engine B from the Server Parser Lab 1.0/1.1 (#635).
  - `parser.py` (batched events, column-wise records), `raw_evidence.py` (one-pass coverage, streaming digest), `forensic_audit.py`, `parser_child.py` (streaming writer) and `raw_artifact.py` (P1/P4).
  - Output byte-identical to `4f7466ec` (28/28 demos; 46/46 runs on 8 vCPU).
  - The build installs only `requirements.lock.txt` (30 distributions, sha256) on a base image pinned by digest.
  - The `adapter.py`, `worker.py` and `settings.py` blobs are unchanged.
  - Record: `docs/server-parser/SERVER_PARSER_2_0_RELEASE.md`.
- Release:
  - Queue idle (0 active jobs).
  - Merge with the service source pinned (`4f7466ec`) and the watch-pattern freeze in place: nothing deployed.
  - `PARSER_REVISION`/`PARSER_BUILD_REVISION` = `git:d8d76880…` with skipped deploys.
  - **Persistent source aligned:** `connect-service-source` to `commitSha d8d76880…`.
    - The resulting deployment `bf5ddb56` was **SKIPPED** by the freeze.
    - Exactly one deployment was then built: `6f08f497`, SUCCESS, created 18:07:17Z, image `sha256:7587c583…`. Its build log shows `lock verified: 30 distributions`. `c372485e` is REMOVED (can roll back).
  - Both `/version` hosts (18:09Z): demoparser2 0.42.2, revision = semantic = build = `git:d8d76880…`, `embedded` true, `declared_revision_matches` true.
  - App identity values overwritten in place and published (~18:20Z). `/api/public/parser-attestation-runtime` names only the released commit on both app hosts.
- Pins:
  - deployment `c372485e…` → `6f08f497…`;
  - commit `4f7466ec…` → `d8d76880…` (4 in the recorder, 3 in the assertion);
  - parser.py `0a039253…` → `56eabe88…`;
  - raw_evidence.py `3890313e…` → `cdf8df73…`;
  - the adapter.py, worker.py, settings.py and workflow blobs and parser version 0.42.2 are unchanged.
- R5.8.33 migration (`supabase/migrations/20261214183000_r5_8_33_repin_runtime_release.sql`; spec and rollback in `docs/reference/r5_8_33/`):
  - recorder `e477fc60…` → `fe6ac663…`. This equals `r5_8_11.target_md5` and the read-only md5 of the managed recorder with the four pins replaced.
  - assertion `dd1f25cc…` → `3dbe4241…` (read-only md5 after the same replacements); workflow guard `f74d8af9…` unchanged.
  - Production dry run before merge: the full DO body reached `R5_8_33_DRY_RUN_OK_ROLLED_BACK`, and both md5s were unchanged afterwards.
- Rollback: Railway `c372485e` (and the service source back to `4f7466ec`), plus `docs/reference/r5_8_33/rollback.sql`, plus the R5.8.32 app identity values.

## 2026-12-14 — R5.8.34: deployment re-pin after the R5.8.33 rollback drill

- **Rollback drill** (owner-authorized, queue idle):
  - redeploy of the `c372485e` build → `817be936` served `build.commit 4f7466ec` within ~1 min, without rebuilding;
  - then redeploy of the `6f08f497` build → `5808f41e` served `d8d76880` again, `declared_revision_matches` true.
- **Finding:** a Railway redeploy of an older build keeps the **current** service variables.
  - During the drill `PARSER_REVISION` stayed `git:d8d76880…`, so `declared_revision_matches` was false.
  - A real rollback must also set `PARSER_REVISION`/`PARSER_BUILD_REVISION` back to the restored commit, then apply `rollback.sql` and put back the previous app identity values.
- **Pins:**
  - every redeploy gets a new deployment id, so only the deployment pin moves: `6f08f497…` → `5808f41e…` (1 in the recorder, 1 in the assertion);
  - commit `d8d76880…`, the critical blobs and parser 0.42.2 are those of R5.8.33.
- **R5.8.34 migration** (`supabase/migrations/20261214220000_r5_8_34_repin_runtime_release.sql`; spec and rollback in `docs/reference/r5_8_34/`):
  - recorder `fe6ac663…` → `dc84c457…` (generator = read-only md5);
  - assertion `3dbe4241…` → `15c15e43…` (read-only md5);
  - production dry run reached `R5_8_34_DRY_RUN_OK_ROLLED_BACK`.
- **App identity values:** unchanged (same commit).
