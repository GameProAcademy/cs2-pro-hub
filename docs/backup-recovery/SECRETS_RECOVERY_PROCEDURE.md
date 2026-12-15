# Production parser — secrets recovery procedure

**Rule.** Secret values exist only in the providers (Railway variables, Lovable Cloud Secrets) and in the owner's password manager or encrypted backup. They never appear in Git, documents, CI artifacts, logs, chat or tickets. No tool in this repository reads or exports them.

## Inventory (names only)

| Name | Where set | Secret | Read by worker code | Paired with | Purpose | Responsible |
| --- | --- | --- | --- | --- | --- | --- |
| `PARSER_TOKEN` | Railway `cs2-demo-parser` | yes | yes | App-side `DEMO_PARSER_TOKEN` (Lovable Secrets) | Bearer token for `/v1/parse` and `/v1/runtime/preflight` | Owner |
| `DEMO_PIPELINE_BRIDGE_SECRET` | Railway | yes | yes | App-side bridge secret (Lovable Secrets) | Durable bridge and H3E91 execution recorder | Owner |
| `DEMO_PARSER_TOKEN` | Railway | yes | **no** (app-side name; kept on Railway) | — | Legacy copy; candidate for removal (owner decision) | Owner |
| `DEMO_PIPELINE_BRIDGE_URL` | Railway | no, but **sensitive** | yes | App bridge endpoint | Bridge endpoint; with the secret, starts the queue consumer | Owner |
| `ENVIRONMENT`, `PARSER_REVISION`, `PARSER_BUILD_REVISION`, `PARSER_CONTRACT_VERSION`, `MAX_DEMO_BYTES`, `MAX_PAYLOAD_BYTES`, `DOWNLOAD_TIMEOUT_SECONDS`, `PARSE_TIMEOUT_SECONDS` | Railway | no | yes | — | Runtime settings (`settings.py`) | Owner |
| `MAX_DEMO_SIZE_BYTES`, `MAX_RESPONSE_BYTES`, `GATE_1E1_DEPLOY_NONCE` | Railway | no | **no** | — | Not read by the worker at `4f7466ec` | Owner |

## Owner backup of the values (owner action, not done by this mission)

1. In Railway → `cs2-demo-parser` → Variables, use the panel's *raw editor* to view the variables. Do this on a trusted device only.
2. Store **all 15** name=value pairs, secret and non-secret, in the password manager. Alternatively use an encrypted file, for example `age`- or `gpg`-encrypted, kept outside any repository.
3. Record the date and the deployment id.
4. Verify it by reading back the count of entries (15) and the names, **without** printing the values.
5. Repeat after any authorized variable change.

## Recovery

### Case 1: values lost, provider intact

Nothing to do: the values are still in Railway and Lovable.

### Case 2: service recreated, values available in the owner backup

1. Enter the non-secret values from the backup.
2. Enter `PARSER_TOKEN` and `DEMO_PIPELINE_BRIDGE_SECRET` from the backup.
3. Follow the runbook §3d: deploy without the bridge variables first.

### Case 3: values lost everywhere, or a leak suspected — rotate the pair in one window

This is DR runbook scenario 5.

1. Generate two new random values on a trusted device, for example `python3 -c "import secrets;print(secrets.token_urlsafe(48))"`. Do not log them.
2. In **Lovable Cloud Secrets**, set the app-side parser token and the bridge secret to the new values.
3. In **Railway**, set `PARSER_TOKEN` to the new parser token and `DEMO_PIPELINE_BRIDGE_SECRET` to the new bridge secret.
4. Republish or redeploy both sides in the same window.
5. Watch for `worker.auth_failed`. Jobs stay queued during the window.
6. Update the owner backup.

## What tests use

Restore drills generate a fresh random `PARSER_TOKEN` per run (`secrets.token_urlsafe(32)`). It is never stored and never printed. The bridge variables are absent, and the tools refuse to run if they are set. No production secret is used anywhere in B&R 1.0.
