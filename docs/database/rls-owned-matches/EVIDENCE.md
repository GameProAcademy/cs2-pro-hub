# What is proven, and where (2026-12-24)

## Proven in the lab

| Claim                                                                | Where                        | Evidence                                                                                                                           |
| -------------------------------------------------------------------- | ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Same authorization as today                                          | SQL lab 17.12                | 87 checks, 26 personas (`RESULTS.md`)                                                                                              |
| Same answers in the real app                                         | Disposable Supabase          | 343 distinct requests made by the app, equal in the four phases (`rehearsal/APP.md`)                                               |
| Nobody reads the matches of others                                   | Disposable Supabase          | 0 foreign rows in 4 x 1,024 app calls; 0 in 4 x 300 app requests sent again with the token of another user; 0 in the Coach prompts |
| Blocked accounts are refused by the server                           | Disposable Supabase          | Second factor pending (e-mail and TOTP), inactive (two reasons), signed out: 100 of 100 per phase                                  |
| Arsenal, match list, match page and Coach work with the new policies | Disposable Supabase, browser | 10 kinds of access with the app open, no page error                                                                                |
| Rollback restores the original                                       | Disposable Supabase          | `pg_dump` of the whole schema identical, twice (`rehearsal/REHEARSAL.md`)                                                          |
| No failure leaves it half applied                                    | Disposable Supabase          | 22 provoked failures (`rehearsal/FAILURES.md`)                                                                                     |
| No error for people using the app during the change                  | Disposable Supabase          | 40 changes in a row, 8,025 requests, 0 errors (`rehearsal/IMPACT.md`)                                                              |
| The two ownership functions agree                                    | CI gate                      | 23,520 random answers, 0 different; 7 one-sided or wrong changes refused                                                           |

## Read in production, without changing anything

- The eight functions, four policies and row limits used by the lab are the ones in production (md5 and text).
- `supautils.policy_grants` holds the same hidden list of Auth, Storage and Realtime tables.
- 29 matches, 129,191 events, 39 users, 0 live sessions on 2026-12-24. No tick with two weapons on 2026-12-22.

## Not proven in production

| Item                                                          | Why                                                                                 |
| ------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Execution plan under the session of a user, and the real gain | Needs the change applied, or a user's session                                       |
| How long the pause lasts                                      | Depends on the production CPU. Ceiling: 7 s                                         |
| `03_verify.sql` itself                                        | Never run there. It simulates the identity of real users, read-only: needs approval |
| Behaviour with staff, second factor and inactive sessions     | No such session exists there now                                                    |
| The app on Cloudflare Workers with the new policies           | The rehearsal ran the production build on Node, not on the Workers runtime          |

## Not tested anywhere

- Coach with the real AI: the rehearsal answered locally, without key or cost, and checked what was **sent** to it.
- Team assistant with a real question, Coach on a phone, full regression of the other screens.
- Real demos: the data was synthetic.
