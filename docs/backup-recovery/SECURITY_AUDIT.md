# Backup & Recovery 1.0 — security audit (Phase J)

**Scope:** everything this mission added (branch `feat/production-parser-backup-recovery-1-0`, PR #619) and everything it did against live systems.

**The repository is public.** That raises the bar on what may be committed or uploaded as a CI artifact.

## 1. What was done against live systems

| System | Actions | Writes |
| --- | --- | --- |
| Railway | `list-projects`, `describe-environment`, `describe-service`, `list-deployments`, `get-logs` (build and deploy streams). **`list-variables` was not called**, because it returns values. | None |
| Lovable | `get_database_status` | None. No SQL, no messages, no drafts. |
| Production database | — | None |
| Storage | — | None |
| Production domain | One HTTPS GET attempt to `/health` and `/version`, blocked by the sandbox proxy, so nothing reached production | None |
| GitHub | New branch, commits, draft PR #619; reads of PRs #604 and #612 only | Branch and PR only. `main`, #604 and #612 untouched. |

## 2. Checks

| Check | Result | Evidence |
| --- | --- | --- |
| No secret committed | PASS | `inputs/railway-config.json` holds names only (`valuesCaptured: false`). The unit test `test_runtime_and_config_inputs` asserts that no variable has a `value` and runs the credential scanner. Searching the branch diff for JWTs, `sk_`/`pk_` keys, `ghp_` tokens and private keys returns no match. |
| No credential in reports or logs | PASS | The drill generates a random test `PARSER_TOKEN` per run and never prints it. The CI log of run 48886056510 holds no token value; the only matches are variable *names* and the workflow's masked `GITHUB_TOKEN`. |
| Repository URL without user-info | PASS | `repository_url()` strips `user@` from the origin URL. |
| No `.dem` in Git or artifacts | PASS | `git diff --name-only origin/main...HEAD` lists no `.dem`. The CI drill runs without a demo. The laboratory demo was read locally only, and only its SHA-256 and size appear in reports. |
| No private backup published | PASS | CI artifacts hold only public code (the repository is public), public PyPI wheels and the non-secret configuration. The full backup is uploaded only on manual request. |
| No user data exposed | PASS | No database, storage or queue content was read. |
| Test environment cannot write to production | PASS | Restored workers run on `127.0.0.1` (local) or inside a CI runner, with no bridge variables: `br.py` and `ci-restore.sh` **refuse** to run if `DEMO_PIPELINE_BRIDGE_URL`, `DEMO_PIPELINE_BRIDGE_SECRET`, `DEMO_PARSER_TOKEN` or `PARSER_TOKEN` is set. The production secrets are not known to them. |
| Workflow permissions | PASS | `permissions: contents: read`. No secrets referenced. Actions pinned by commit SHA, the same pins as the existing workflows. |
| Supply chain: dependencies | PASS WITH LIMITATION | Exact versions taken from the production build log. Every wheel is hash-checked (`--require-hashes`, `--no-index`). The lock is byte-identical in two local runs and in CI. **Limitation:** the bytes inside the Railway image are not compared (no registry access). |
| Supply chain: base image | PASS WITH LIMITATION | Pinned by digest `sha256:191083cd…`, the one production used. Not mirrored, so if Docker Hub drops that digest, the reproduced build fails closed. |
| Integrity of backups | PASS | SHA-256 of every artifact. `verify` refuses missing, truncated, altered or unlisted files. Writes are atomic (`.partial` file, then hard link); there is no overwrite; restores are atomic. |
| Access control of local backups | PASS WITH LIMITATION | Files are created with mode 0600. Encryption at rest is the owner's storage responsibility; no secret is inside, so plain storage is acceptable for these artifacts. |
| Retention | Documented | `RPO_RTO_POLICY.md`: CI 30 / 90 days. |

## 3. Residual risks

1. **Railway IDs and domains in a public repository.** The project and service ids and the `parser.gamepro.network` domain were already public in existing documents (for example `docs/WORKER_DEPLOYMENT_RUNBOOK.md`). They are not credentials.
2. **Variable values are not backed up anywhere** except the providers, until the owner runs the procedure in `SECRETS_RECOVERY_PROCEDURE.md`.
3. **Database and storage backups are unverified.** This is a protection gap, not a security exposure.
4. **The weekly scheduled drill** becomes active only if this workflow reaches `main`, which is an owner decision. It uses no secrets and does not touch production.
