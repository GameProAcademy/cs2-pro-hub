# CS2 PRO Security Program — Phase 9: monitoring, logs and alerts (2026-12-10)

## Inventory (existing, reused)

| Source                                                                           | What it already records                                       | Kept                              |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------- | --------------------------------- |
| `account_lifecycle_events`, `admin_audit_logs`                                   | lifecycle and admin actions                                   | yes                               |
| `email_delivery_logs`                                                            | every transactional e-mail (status, idempotency key; no body) | yes                               |
| `admin_alert_log` + `admin_alert_settings`                                       | admin e-mail alerts, deduplicated                             | extended with `security_incident` |
| Worker / Railway logs                                                            | parser runs (no demo content)                                 | yes                               |
| Coach `context_type` provenance                                                  | provider, model, guard counters (no content)                  | yes                               |
| GitHub Actions                                                                   | CI history                                                    | yes                               |
| No log was duplicated: the new table holds only security facts that had no home. |

## New: `public.security_events` (migration `20261211130000`)

Columns: id, occurred_at, event_type, severity (info/warning/critical), outcome, source, user_id,
session_id, resource, request_id, job_id, client_hash (salted SHA-256 prefix of the Cloudflare
address — never the IP), context (≤ 2 KB, flat).
Protection: service-role writer only; credential-looking keys dropped by the database (pass, token,
secret, code, otp, cookie, authorization, api key, bearer, jwt, signature, hmac); no UPDATE, no
TRUNCATE; DELETE only by the retention job; read only by the master admin; RESTRICTIVE session policy.
Retention: 180 days (`security-events-retention`, pg_cron daily 03:53 UTC).

## Events instrumented

| Event                                                                                                     | Where                        | Severity                                   |
| --------------------------------------------------------------------------------------------------------- | ---------------------------- | ------------------------------------------ |
| `account.role_changed`                                                                                    | trigger on `user_roles`      | critical for admin roles, else warning     |
| `account.status_changed`                                                                                  | trigger on `profiles.status` | warning                                    |
| `session.revoked`                                                                                         | `revoke_my_session`          | info                                       |
| `auth.second_factor.verified` / `.enabled` / `.disabled`                                                  | `second_factor_verify`       | info / info / warning                      |
| `auth.second_factor.failed` (drives the 15-min lock)                                                      | `second_factor_verify`       | warning                                    |
| `auth.second_factor.limited` / `.email_failed`                                                            | server functions             | warning                                    |
| `auth.second_factor.locked`                                                                               | server function              | **critical → admin e-mail** (1/h per type) |
| `upload.rate_limited` / `.concurrency_limited` / `.rejected`                                              | upload server functions      | warning                                    |
| `worker.auth_failed`                                                                                      | pipeline worker bridge       | warning                                    |
| `coach.rate_limited` / `coach.output_blocked`                                                             | Coach                        | info / warning                             |
| Never stored: passwords, tokens, cookies, secrets, API keys, verification codes, Coach conversation text. |
| Sign-in success/failure of the password step itself happens in the auth server (Lovable Cloud Auth        |
| logs); `profiles.last_login_at` + `account_network` keep the app-side sign-in facts (unchanged).          |

## Alerts

Critical events → existing admin alert channel (Hostinger mail, recipient configured in Command
Center), deduplicated per event type and hour. Player-facing takeover alerts (Phase 5) now also fire
after the e-mail second step is turned on/off (server-side, after the verified code).

## Monitoring queries (master admin, SQL)

```sql
-- last 24 h by type
SELECT event_type, severity, count(*) FROM public.security_events
 WHERE occurred_at > now() - interval '24 hours' GROUP BY 1,2 ORDER BY 3 DESC;
-- accounts with repeated wrong codes
SELECT user_id, count(*) FROM public.security_events
 WHERE event_type = 'auth.second_factor.failed' AND occurred_at > now() - interval '1 hour'
 GROUP BY 1 HAVING count(*) >= 5;
-- parser health
SELECT status, count(*) FROM public.demo_jobs WHERE queued_at > now() - interval '7 days' GROUP BY 1;
```

Parser and Coach metrics already exist (job states/timings in `demo_jobs`; Coach provenance and
reservation table); no extra observability service was added (budget zero).

## Tests / evidence

pgTAP `70_security_events` 14/14 (append-only, redaction, retention, access). Production (rolled back):
context `{password, note}` stored as `{note}`; UPDATE / DELETE / TRUNCATE → `SECURITY_EVENTS_APPEND_ONLY`;
anon/authenticated cannot execute the writer; cron job present. E-mail delivery: see program report.
