# CS2 PRO Security Program — Phase 8: WAF, DDoS and infrastructure (2026-12-10)

Evidence collected read-only (DNS over HTTPS from the browser, response headers from production,
Railway API). No DNS record, plan or billing was changed. No load or DDoS test was run.

## Infrastructure map

| Name                      | Resolves to                                                                           | Operated by                                                                 | Notes                                                  |
| ------------------------- | ------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- | ------------------------------------------------------ |
| `gamepro.network` / `www` | A 185.158.133.1                                                                       | Lovable hosting (served through Cloudflare: `server: cloudflare`, `cf-ray`) | app + server functions + `/api/public/*`               |
| nameservers               | `ns1/ns2.dns-parking.com`                                                             | Hostinger DNS (owner)                                                       | **not** a Cloudflare zone of the owner                 |
| `*.gamepro.network`       | CNAME → apex (wildcard)                                                               | Hostinger DNS                                                               | every unknown sub-name answers with the app            |
| `parser.gamepro.network`  | CNAME `oya1wvv0.up.railway.app`                                                       | Railway (`cs2-demo-parser`)                                                 | token-protected `/parse`; public `/health`, `/version` |
| Database/Auth/Storage     | Lovable Cloud (Supabase) project `91478977-…`                                         | Lovable                                                                     | RLS + hook (Phases 1–5)                                |
| E-mail                    | Hostinger Mail API (`email.transport.server.ts`), sender mailbox configured by secret | Hostinger                                                                   | `gamepro.network` has **no MX, SPF or DMARC**          |

## Headers (production, before → after)

| Header                                                                                                                                                                                                                                                                   | Before (verified)                                | After this PR (prod hosts only)                                                                        |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| HSTS                                                                                                                                                                                                                                                                     | `max-age=31536000; includeSubDomains` (platform) | unchanged                                                                                              |
| X-Content-Type-Options                                                                                                                                                                                                                                                   | `nosniff` (platform)                             | unchanged                                                                                              |
| Referrer-Policy                                                                                                                                                                                                                                                          | `strict-origin-when-cross-origin` (platform)     | unchanged                                                                                              |
| Framing                                                                                                                                                                                                                                                                  | none                                             | `CSP frame-ancestors 'none'` + `X-Frame-Options: DENY`                                                 |
| CSP                                                                                                                                                                                                                                                                      | none                                             | `frame-ancestors 'none'; base-uri 'self'; object-src 'none'` (no script directives → no breakage risk) |
| Permissions-Policy                                                                                                                                                                                                                                                       | none                                             | camera, microphone, geolocation, usb, serial, hid, payment, interest-cohort denied                     |
| COOP                                                                                                                                                                                                                                                                     | none                                             | `same-origin-allow-popups` (OAuth/FACEIT/Steam pop-ups keep working)                                   |
| Not applied on the Lovable preview host (the editor frames it). The Chrome extension does not frame                                                                                                                                                                      |
| the app (no iframe in `extensions/match-importer`). No Stripe integration exists in the code (NÃO APLICÁVEL).                                                                                                                                                            |
| Cookies: the app keeps the auth session in browser storage (supabase-js), no auth cookies → `HttpOnly`/`SameSite` NÃO APLICÁVEL; XSS remains the main token-theft path (residual: a script-src CSP needs a nonce strategy in TanStack SSR — not done to avoid breakage). |
| CORS: server functions are same-origin with TanStack's CSRF middleware (`src/start.ts`); `/api/public/*` are server-to-server and secret-authenticated.                                                                                                                  |

## Cloudflare Free — what is actually available

The Free plan includes the Free Managed Ruleset (deployed by default), custom rules and one rate
limiting rule; the full Cloudflare Managed Ruleset is not available on Free (developers.cloudflare.com/waf).
**Applicability:** gamepro.network is not a Cloudflare zone of the owner (DNS at Hostinger, hosting at
Lovable). Using these rules would require moving DNS to a free Cloudflare account and proxying a
domain that Lovable already serves through its own Cloudflare — a change with impact on custom-domain
SSL, auth redirects, Railway and e-mail. **Not done** (BLOQUEADO: owner decision; documented below).
DDoS: platform-level (Cloudflare in front of Lovable; Railway edge). No paid feature assumed.

## Findings

| ID  | Finding                                                                                                                                 | Severity | Status                                                                              |
| --- | --------------------------------------------------------------------------------------------------------------------------------------- | -------- | ----------------------------------------------------------------------------------- |
| I1  | No anti-framing / permissions headers                                                                                                   | P2       | FIXED (this PR)                                                                     |
| I2  | `gamepro.network` publishes no SPF / DMARC → anyone can spoof `@gamepro.network` mail (phishing of players with fake "security alerts") | P1       | PENDENTE owner (DNS at Hostinger, free)                                             |
| I3  | Wildcard `*.gamepro.network` → app: unused names resolve                                                                                | P2       | PENDENTE owner (remove wildcard if not needed)                                      |
| I4  | No CAA record                                                                                                                           | P3       | PENDENTE owner (optional)                                                           |
| I5  | WAF custom/rate rules unavailable without a Cloudflare zone                                                                             | P2       | BLOQUEADO (owner decision) — app-level limits (Phases 4/6) cover the critical paths |
| I6  | Railway: non-root image, health check, restart ALWAYS, 2 secrets only, deploys gated                                                    | —        | CONFIRMADO                                                                          |

## Owner actions (free)

At Hostinger DNS for `gamepro.network` (the domain does not send mail; the app sends from the
configured mailbox):

1. TXT `@` → `v=spf1 -all`
2. TXT `_dmarc` → `v=DMARC1; p=reject; adkim=s; aspf=s` (an explicit record overrides the wildcard)
3. Optional: remove the `*` CNAME; add CAA `0 issue "letsencrypt.org"` + the CA Lovable uses (check before adding).

Rollback: revert the PR (headers are added only in `src/server.ts`).
