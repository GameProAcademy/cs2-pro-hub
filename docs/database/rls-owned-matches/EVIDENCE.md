# What is proven, and where (2026-12-24)

## Proven in the lab

| Claim                                                                | Where                        | Evidence                                                                                                                           |
| -------------------------------------------------------------------- | ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Same authorization as before the change                              | SQL lab 17.12                | 87 checks, 26 personas (`RESULTS.md`)                                                                                              |
| Same answers in the real app                                         | Disposable Supabase          | 343 distinct requests made by the app, equal in the four phases (`rehearsal/APP.md`)                                               |
| Nobody reads the matches of others                                   | Disposable Supabase          | 0 foreign rows in 4 x 1,024 app calls; 0 in 4 x 300 app requests sent again with the token of another user; 0 in the Coach prompts |
| Blocked accounts are refused by the server                           | Disposable Supabase          | Second factor pending (e-mail and TOTP), inactive (two reasons), signed out: 100 of 100 per phase                                  |
| Arsenal, match list, match page and Coach work with the new policies | Disposable Supabase, browser | 10 kinds of access with the app open, no page error                                                                                |
| Rollback restores the original                                       | Disposable Supabase          | `pg_dump` of the whole schema identical, twice (`rehearsal/REHEARSAL.md`)                                                          |
| No failure leaves it half applied                                    | Disposable Supabase          | 22 provoked failures (`rehearsal/FAILURES.md`)                                                                                     |
| No error for people using the app during the change                  | Disposable Supabase          | 40 changes in a row, 8,025 requests, 0 errors (`rehearsal/IMPACT.md`)                                                              |
| The two ownership functions agree                                    | CI gate                      | 23,520 random answers, 0 different; 7 one-sided or wrong changes refused                                                           |

## Read in production before the application

- The eight functions, four policies and row limits used by the lab are the ones in production (md5 and text).
- `supautils.policy_grants` holds the same hidden list of Auth, Storage and Realtime tables.
- 29 matches, 129,191 events, 39 users, 0 live sessions on the morning of 2026-12-24. No tick with two weapons on 2026-12-22.

## Proven in production, 2026-12-24 (`APPLIED.md`)

| Claim                                     | Evidence                                                                         |
| ----------------------------------------- | -------------------------------------------------------------------------------- |
| The reviewed text is what ran             | md5 of the 10 statements recorded by the database                                |
| Only four policies and one function       | md5 of the rest of the catalog, before and after                                 |
| Same access                               | `03_verify.sql`: 38 PASS, 0 FAIL; answers and screens identical before and after |
| Staff as before                           | Staff session, 29 matches                                                        |
| The gain                                  | `arsenal_usage_rows` 1,245 to 43 ms; Coach reading 7.9-8.8 s to 1.1 s            |
| The pause                                 | About 4.9 s                                                                      |
| The app on Cloudflare Workers, real Coach | Match list, Arsenal, 3 match pages and one question                              |

## Not proven in production

| Item                                                  | Why                                                                      |
| ----------------------------------------------------- | ------------------------------------------------------------------------ |
| Second factor pending, account inactive by inactivity | No such session existed there: the 2 `NOT COVERED` lines of the verifier |
| Execution plan under the session of a user            | Only the times were measured                                             |
| Gain on an account with many matches                  | The test account has 3                                                   |
| Errors of the Worker                                  | Partial: only 7 events could be read for the 15 minutes                  |

## Not tested anywhere

- Team assistant with a real question, Coach on a phone, full regression of the other screens.
