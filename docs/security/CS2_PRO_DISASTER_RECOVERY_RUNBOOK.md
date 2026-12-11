# CS2 PRO — Disaster recovery runbook

Owner: GamePro (admin master). Official DB: Lovable Cloud project `91478977-…` only.
Never restore over production "to test". Never paste secrets in chat, tickets or docs.
Every incident: open a note with time, who, what was observed, decisions; keep it after closing.

Common validation after any recovery (VALIDATE): sign in with a test account; `/dashboard`,
`/matches`, `/profile`, `/settings/security` load; upload one small known demo and see it processed;
send one Coach message; `security_events` receives new rows; no new errors in Lovable logs / Railway logs.

| # | Scenario | Detection | Containment | Diagnosis | Recovery | Return |
|---|---|---|---|---|---|---|
| 1 | Database unavailable | app errors on every page; Lovable status; `/health` of app OK but data calls fail | nothing to stop; tell players (status message) | Lovable Cloud status page, Usage (credits/paused?) | resume project if paused (credits); otherwise wait/support | VALIDATE |
| 2 | Data corruption (bad migration / bug) | wrong numbers, failing pgTAP/CI, admin reports | stop publishing; pause cron jobs touching the data if needed | find the first bad write (security_events, updated_at, git log of migrations) | prefer a forward fix (SQL from a reviewed PR). Restore the daily backup only if the damage is wide and older than the last good snapshot — accept loss of writes since then | VALIDATE; write post-mortem |
| 3 | Accidental deletion | missing rows / user report | stop the operation; no further deletes | which rows, when; is a backup before that time available (≤ 14 days)? | small: re-insert from the latest monthly export (restored locally) by reviewed SQL; large: in-place restore of the last good daily backup | VALIDATE |
| 4 | Admin account compromised | `account.role_changed` critical alert; unknown sessions in `/settings/security`; e-mail alerts | from another admin/owner: end all sessions of that account (`/settings/security` → Sair de todos), reset its password via e-mail, enable the e-mail second step | `security_events` (roles, sessions, 2nd-step failures), `admin_audit_logs` | remove unexpected roles by SQL as owner; rotate any secret the admin could read (Lovable secrets, Railway variables) | VALIDATE; review roles weekly for a month |
| 5 | Secret leaked | key seen in a log/commit/screenshot; provider abuse alert | revoke at the provider immediately | which secret, where exposed, since when | create a new value at the provider → set it in Lovable Cloud Secrets / Railway variables (never in code) → redeploy/republish; for `DEMO_PARSER_TOKEN` / `DEMO_PIPELINE_BRIDGE_SECRET` set the SAME new value on both sides in one window | VALIDATE; purge the leaked copy (git history only via GitHub support if needed) |
| 6 | Parser compromised | `worker.auth_failed` bursts, unexpected outbound traffic, wrong results | Railway: remove the public domain or scale to 0; rotate both worker secrets | Railway logs, deploy history, image commit (`/version`) | redeploy a known-good commit from GitHub (Railway rollback); jobs stay queued | reprocess affected jobs; VALIDATE |
| 7 | Railway unavailable | jobs stay `queued`; `/health` fails | none (queue holds jobs) | Railway status | wait; or redeploy the same Dockerfile on another Railway service (same variables) and point `parser.gamepro.network` CNAME to it | drain queue; VALIDATE |
| 8 | AI provider (OpenRouter) unavailable | Coach errors `COACH_PROVIDER_*` | circuit breaker already limits retries | provider status | wait (no paid fallback by decision) | Coach message test |
| 9 | Cloudflare / Lovable edge unavailable | site unreachable | — | status pages | wait; DNS is at Hostinger, hosting at Lovable — no owner action changes it | VALIDATE |
| 10 | Defective deploy | errors after publish; CI/E2E failures | stop further merges | compare bundle `index-*.js` with the last good one | re-publish the previous good commit (revert PR on GitHub → Lovable publish) | VALIDATE |
| 11 | Storage failure | uploads fail, demo downloads 5xx | pause uploads message | Lovable status, storage errors in logs | wait; objects missing after recovery → ask players to re-upload; RAW can be regenerated | VALIDATE |
| 12 | Lost files (demos) | job errors `DEMO_NOT_FOUND` | — | which uploads | player re-uploads (dedupe by SHA keeps history consistent) | reprocess |

## Monthly export (owner, free)
1. Lovable → Cloud → Database → Manage → Settings → Export data. Wait for the e-mail.
2. Download the archive to an encrypted disk / encrypted cloud folder you control (it holds password hashes).
3. Keep 3 months; delete older copies.

## Yearly restore drill (owner or engineer, local only)
1. Install PostgreSQL 16 locally (never a production host).
2. `createdb cs2_restore_drill && pg_restore --no-owner --no-privileges -d cs2_restore_drill <export>`.
3. Check: table count ≈ production (141 public tables), row counts of `matches`, `profiles`, `teams`,
   `coach_messages`; `supabase_migrations.schema_migrations` latest version = repository latest.
4. Drop the local database and delete the decrypted archive.

## Contacts / where things live
Lovable Cloud panel (DB, users, storage, secrets, backups) · Railway project "CS2 Pro Parser Worker" ·
GitHub `GameProAcademy/cs2-pro-hub` · DNS at Hostinger · e-mail sending: Hostinger Mail API mailbox.
