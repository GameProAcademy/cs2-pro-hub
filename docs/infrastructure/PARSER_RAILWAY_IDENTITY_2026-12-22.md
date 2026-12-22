# Production parser identity on Railway (read-only, 2026-12-22)

**Production traffic goes to `cs2-demo-parser-staging`, project GamePro Ops.** The name is left over
from the migration; the service is the production parser. Nothing was changed on Railway.

|                | Active                                                      | Old                                                   |
| -------------- | ----------------------------------------------------------- | ----------------------------------------------------- |
| Project        | GamePro Ops `7307eceb`                                      | CS2 Pro Parser Worker `aa2176ec`                      |
| Service        | `cs2-demo-parser-staging` `daa98665`                        | `cs2-demo-parser` `706fa246`                          |
| Environment    | `production` `d6810adb`                                     | `production` `2385d707`                               |
| Custom domain  | `parser.gamepro.network`                                    | none                                                  |
| Railway domain | `cs2-demo-parser-staging-production.up.railway.app`         | `cs2-demo-parser-production.up.railway.app`           |
| Deployment     | `557fe0a4`, SUCCESS, 2026-12-18 03:32 UTC, commit `158c9d6` | none active: recent ones are REMOVED                  |
| Last FAILED    | none seen                                                   | `94da0fef`, 2026-10-28, image build, commit `c38f209` |

## Evidence

| Check                          | Result                                                                                                        |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| Worker `cs2pro-web` variables  | `DEMO_PARSER_URL` = `https://parser.gamepro.network/v1/parse`; expected build `158c9d64`, revision `cccdacc7` |
| `/version` on the domain       | demoparser2 0.42.2, revision `cccdacc7`, build `158c9d64`, contract 1: equal to the Worker's expectation      |
| `/health`                      | `ok`                                                                                                          |
| Attestation `cc45296a`         | VERIFIED, 2026-12-18 04:29 UTC; names this project, service, environment and deployment                       |
| Jobs finished since the deploy | 9 processed, all with revision `cccdacc7`, last 2026-12-22 03:46 UTC; 3 `blocked_raw_audit` with no revision  |
| `/version` on the old domain   | HTTP client error, no answer from a parser                                                                    |

- **Why the old project looks FAILED.** Railway shows `94da0fef` as its latest deployment. Newer ones
  (14 and 18 December) worked and were later removed. On 14 December the attestation `496f75a2` still
  tied `parser.gamepro.network` to the old service, so the domain moved after that.
- **Two commits, one parser.** `158c9d6` is the build and `cccdacc` the declared semantic revision.
  `git diff` of `services/cs2-demo-parser` is empty between `cccdacc7`, `158c9d64` and today's `main`, and
  the blobs of the five critical files equal the hashes in the attestation.

## Points to decide

1. **`STAGING_ACCESS_TOKEN`** is still defined. The code (`services/cs2-demo-parser/settings.py`) says
   production never configures it. The staging gate was removed from the Worker, so it looks unused.
2. **Automatic deploy.** The service follows `main` with the watch path `/services/cs2-demo-parser/**` and
   does not wait for CI (`checkSuites: false`). A merge that touches that folder replaces the
   production parser, and the Worker's expected revision would then no longer match.
3. **Name.** `CS2PRO_CUTOVER.md` asked for a production service separate from staging. What happened was
   the promotion of the staging service. Renaming it would avoid a deletion by mistake.
4. **Old project.** It has no active deployment but still holds variables and can be redeployed.

## Pending, read-only

| Item                                                 | Status      | Reason                                                                                |
| ---------------------------------------------------- | ----------- | ------------------------------------------------------------------------------------- |
| DNS record of `parser.gamepro.network` at Cloudflare | **PENDING** | The read was blocked by the session's permissions and was not tried by another route  |
| Railway request logs                                 | **PENDING** | Not read. Traffic is inferred from the Worker's URL, `/version` and the finished jobs |
| Variable values                                      | **PENDING** | Only names were read, on purpose. The value of `ENVIRONMENT` is unknown               |

No change was made to Railway, Cloudflare, DNS, variables or deployments.
