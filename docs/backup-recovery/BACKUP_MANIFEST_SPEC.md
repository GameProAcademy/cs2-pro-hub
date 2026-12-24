# `backup-manifest.json` — specification (schema `cs2pro.br.backup-manifest.v1`)

Written by `tools/backup-recovery/br.py manifest` and checked by `br.py verify`. One manifest describes one backup directory. It is written once (atomic create, never overwritten).

**It never contains secrets.** The writer scans its own output for credential-like text (JWTs, `sk_`/`pk_` keys, GitHub tokens, private keys) and refuses to write if it finds any.

## Backup directory layout

```
<backup>/
  backup-manifest.json
  code/repository.bundle            git bundle; history reachable from the commit
  code/code-manifest.json           commit, tree id, SHA-256 of every worker file
  dependencies/wheelhouse/*.whl     the exact production wheels (30)
  dependencies/requirements.lock.txt  name==version --hash=sha256:…
  dependencies/dependency-manifest.json
  config/railway-config.json        non-secret Railway configuration and variable names
```

## Fields

| Field | Type | Meaning |
| --- | --- | --- |
| `schema` | string | `cs2pro.br.backup-manifest.v1` |
| `backupId` | string | Operator-chosen id, for example `br1-20261211-4f7466ec` |
| `createdAt` | string | UTC ISO-8601 |
| `commit` | string | Full 40-hex SHA of the worker source. Must equal `production-runtime.json.commit`. |
| `repository` | string or null | `origin` URL with any user-info removed |
| `python` | string | `3.12` |
| `demoparser2` | string | `0.42.2` |
| `dependencies` | object | Package → exact version (30 entries) |
| `baseImage` | string | Base image pinned by digest |
| `productionImage` | object | Railway image reference, manifest digest, config digest, platform (as read from the build log) |
| `configuration` | object | Service name, Railway project id, `valuesCaptured` (always false in the repository) |
| `components.included` | array | Must contain `code`, `dependencies`, `config` |
| `components.excluded` | object | Component → reason (secrets, database, storage, production image) |
| `artifacts[]` | array | `{path, bytes, sha256}` for **every** file in the backup except the manifest itself |
| `validation.state` | string | `CREATED_NOT_RESTORED` when written. Restore results are recorded separately in the restore report, so the manifest stays immutable. |

## Verification rules (`br.py verify`)

1. The file parses as JSON, and `schema` matches.
2. `commit` is a full SHA.
3. `components.included` has the three required components.
4. Every artifact exists, with the same byte size and SHA-256.
5. No file in the directory is missing from `artifacts`.
6. No credential-like text appears in the manifest.

Any failure produces a non-zero exit and a JSON error naming each problem, for example `sha256:dependencies/requirements.lock.txt`. A failed verify is never reported as a usable backup.

## Location of the artifacts

| Copy | Location | Retention |
| --- | --- | --- |
| Laboratory (this mission) | `/tmp/br/backup-20261211-4f7466ec` on the laboratory host | Ephemeral; not a durable copy |
| CI | `backup-recovery-evidence` (manifests, lock, config, reports), every run, 30 days. `backup-recovery-full` (bundle, wheelhouse, reproduced image tarball), on `workflow_dispatch`, 90 days. The repository is public, so CI artifacts are visible to any signed-in GitHub user. They hold only public code, public PyPI wheels and non-secret configuration. | 30 / 90 days |
| Owner copy | To be decided (encrypted disk or cloud folder). This is the only copy that can hold secret values. | Owner policy |
