# A2 Autopilot + Supabase Migration Readiness 1.0: Phase 0 current state

Read on 2026-12-12 (UTC). Every production read was a `BEGIN TRANSACTION … READ ONLY` query or a read-only API call. Nothing was written to Lovable, Railway, GitHub `main` or the PRs #604/#612/#619.

Each line is marked **[proven]** (observed in a source named on the line), **[hypothesis]**, or **[missing]** (evidence that does not exist yet).

## 1. GitHub

| Item | State | Source |
| --- | --- | --- |
| `main` | `59f39839` (docs-only #627, UX 1.1). No change under `supabase/`, `tools/`, `services/` or the pipeline since `d12f1496` [proven] | `git log origin/main` |
| PR #604 | Draft, open, head `7bcad0bd`, unchanged [proven] | `gh pr view` |
| PR #612 | Draft, open, head `9b8fa650`, unchanged [proven] | `gh pr view` |
| PR #619 | Draft, open, head `a6b3f54b`, unchanged [proven] | `gh pr view` |
| PR #625 | Draft, open. Head at start of this mission `739fe96e`. CI on that head: Data Layer Recovery Lab run 48925621027 success (artifact 16595353282: lab 23/23, A2 scan PASS, negatives 15/15); Quality Gates run 48925621090 success [proven] | `gh run list` |

**Branch decision.** This mission's work goes on the existing #625 branch, `feat/data-layer-backup-recovery-1-0`. Reasons: the autopilot calls `dlr.py`, `run_a2.sh` and `negative_tests.sh`, which exist only there, and the branch is a Draft that only adds tooling, docs and a CI workflow (no production code path). No history is rewritten.

## 2. Lovable Cloud (production, project `91478977-…`)

The values are unchanged since the A2 mission [proven: READ ONLY query, 2026-12-12T04:20Z].

| Item | Value |
| --- | --- |
| Server / database size | PostgreSQL 17.6 / 187,829,395 bytes |
| Migrations | 271 (last `20261211150000`) |
| Public tables / functions | 144 / 318 |
| Policies | 254 |
| Active cron jobs | 11 |
| Storage | `avatars` 0; `cs2-raw-evidence` 4,738 objects / 609,728,438 B; `demos` 55 / 18,199,492,131 B; `r5-forensic-staging` 1 / 473,748,061 B; `team-media` 0. Total ≈ 19.28 GB |
| Storage policies | 14 on `storage.objects` |
| Jobs | blocked_raw_audit 11, cancelled 1, failed 18, processed 37 |
| Queue `demo_parse` | live 0, archived 134, sequence 143 |
| Auth | users bucket "<50" (exact count not read on purpose); identities `{email: 10}`; MFA factors 0 |
| Schema versions | `auth.schema_migrations` max `20261116120000`; `storage.migrations` max id 81 |

**[missing]** Lovable Cloud region (Lovable shows it under Cloud → Overview → Advanced settings → Project location; only the owner can read it). **[missing]** Backups panel state (A1).

## 3. Railway (read-only)

- Projects: "CS2 Pro Parser Worker" and the empty `br-a5-recovery-drill-temp` (kept on purpose) [proven].
- Worker deployment `c372485e`, SUCCESS, commit `4f7466e`, region **sfo** [proven].
- The worker holds no database credential. It calls the app bridge at `gamepro.network/api/public/pipeline-worker` [proven: code and variable names, values never read].

## 4. Supabase (personal account)

- No Supabase connector is connected in this session [proven]. The registry offers one (not installed). Without it no project, organization or price in the owner's account can be read.
- No project was created. No cost was accepted.

## 5. The owner's machine (linked through the desktop app)

The connected folder is `C:\Users\Thiago\Downloads` (98 GB free of 953 GB) [proven]. The command shell available to Claude is a sandboxed Linux VM (Ubuntu 22.04, Python 3.10, 3.9 GB RAM, 9.3 GB free). In that VM there is **no Docker, no `psql`/`pg_restore`, no Supabase CLI, no `age`, and no sudo**. `gpg` and `git` are present [proven: `device_bash`].

- Package sources: PyPI, github.com and conda.anaconda.org are reachable. apt.postgresql.org and Docker Hub are blocked [proven].
- An attempt to download and run a portable package manager (micromamba, to get PostgreSQL 17 client tools without sudo) **was blocked by auto mode**. It was not retried by another route [proven].
- Consequence: the restore cannot run in that VM. It needs Docker Desktop (WSL2 integration) on Windows itself, or the owner's approval to install the tools.

## 6. Differences from the last report (A2 mission)

| Area | Before | Now |
| --- | --- | --- |
| A2 | BLOCKED (owner had to type ~15 commands) | Still BLOCKED. Now one command (`autopilot.py run`) stops at the exact owner step |
| Auth/Storage | Not audited after restore | Autopilot audits Auth (users, identities by provider, sessions, MFA, tokens, SSO) and Storage (buckets, objects and bytes per bucket, orphans, policy digest) and compares them with the source counts |
| Two copies | Manual instructions | Automated: encrypt, check independence (different device), decrypt-test, delete only the temporary plaintext |
| Migration | Not planned | Readiness, plan M0–M8, validation and cost documents (this mission) |
| Production | — | Unchanged |

## 7. Done / pending / risks / dependencies

- **Done:** `a2/autopilot.py` and 29 unit tests. A LAB run in CI on the synthetic archive. The five documents of this mission.
- **Pending, on the owner:** run the export (panel), connect a second device, install Docker Desktop (or approve the tool install), decide on a paid Supabase project.
- **Risks:**
  - The Lovable export is limited to one per 24 h and 5 GB per file. The database is 0.19 GB, so it fits.
  - "Remove database" in Lovable deletes the database, its backups, users and Storage files, and cannot be undone. It must never be used before migration hypercare ends.
- **Dependencies:** A2 PASS is a precondition for migration stage M5 (rehearsal with real data).
