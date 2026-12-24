# Applied in production on 2026-12-24

**Result: PASS. No rollback was needed.** Approved by the owner before it ran. Times in Brasília (UTC-3).

| Item                       | Value                                                                                             |
| -------------------------- | ------------------------------------------------------------------------------------------------- |
| Commit applied             | `4cfc742dd88eeebcb72cc0be5331ceec3338ed2d`                                                        |
| File run, once and whole   | `04_apply_guarded.sql`, sha256 `e2c71fb0221174ce422d5e72d27fc83cb24590960428d7fca57cb7ee75cc32e6` |
| Date and time              | 2026-12-24, 16:33:15.9 to 16:33:20.8 (19:33 UTC)                                                  |
| Text that ran              | The 10 statements recorded by the database have the same md5 as the ones in the file              |
| Verifier before, `current` | 32 PASS, 0 FAIL, 2 NOT COVERED (16:31)                                                            |
| Verifier after, `proposal` | **38 PASS, 0 FAIL, 2 NOT COVERED** (16:33)                                                        |
| What changed               | The `USING` text of four policies, and one new function                                           |
| Migration history          | **Not recorded there.** The migration is in a separate pull request (last section)                |

The headers of `01_apply.sql` and `04_apply_guarded.sql` still say `NOT APPLIED`. That is on purpose: they are the exact
bytes that were approved and run, and their hashes are part of this record. This file has the current status.

## Access was preserved

| Check                                            | Result                                                                                                   |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| New function against `owns_canonical_match`      | 119 identities x 29 matches, 0 different                                                                 |
| Rows that RLS shows against the rule             | 476 comparisons, 0 different                                                                             |
| Everything else in the catalog, by md5           | The same: 240 other policies, 88 restrictive ones, 342 functions, tables, columns, constraints, triggers |
| Test account                                     | Its 3 matches, none of others; 26 matches of others asked by id: 0 rows                                  |
| Staff                                            | `match_rounds` and `round_events` of the 29 matches, as before; no foreign row in the other two tables   |
| Answers of the three functions, before and after | Identical by md5                                                                                         |
| Match list, Arsenal and 3 match pages            | Identical text, character by character                                                                   |
| Page of a match of another user                  | "Match not found", as before                                                                             |
| Coach, one real question                         | Answered, citing only the 3 matches of the account; estimated cost US$ 0.0034                            |
| 15 minutes afterwards                            | 0 errors in 1,438 answers of the API; 0 timeouts, deadlocks or permission errors in the database         |

Read again at 17:32, only reading: the same four policies and function, nothing else changed.

## Performance

| Measured in production                 | Before               | After |
| -------------------------------------- | -------------------- | ----- |
| `arsenal_usage_rows`, test account     | 1,245 ms             | 43 ms |
| `arsenal_kill_rows`, test account      | 94 ms                | 16 ms |
| `match_result_inputs`, test account    | 94 ms                | 12 ms |
| Data of the Arsenal page               | 5.5 s                | 1.2 s |
| Coach, data read before the model      | 7.9 to 8.8 s (12-22) | 1.1 s |
| Coach, the stage that reads the blocks | 7.1 s (12-22)        | 0.8 s |

One sample per measure, on an account with 3 matches; "after" may have been helped by the cache.

**Pause: about 4.9 s** with the tables locked, more than the 1 s of the rehearsal and below the ceiling of 7 s. Most of it
was the check inside the transaction. No request arrived in that interval.

## Still not covered

1. **Second factor pending** and **account inactive by inactivity**: the two `NOT COVERED` lines. No such session existed
   in production. Both are proven only on the disposable Supabase.
2. The gain for an account with many matches: the test account has 3.
3. The Worker: only 7 of its events could be read for those 15 minutes, all without error, so that coverage is partial.
4. The screens were opened on a desktop. No phone, and no full regression of the other screens.
5. The team assistant with a real question.
6. The existing limits of `RUNBOOK.md`, section 7: two weapons on one tick, and the 1,000 rows of the API.

## The migration

A database rebuilt from the migrations of `main` still gets the old policies. The migration that records this change is in a
**separate pull request**, still a draft: [#749](https://github.com/GameProAcademy/cs2-pro-hub/pull/749). It does nothing in
a database that is already as production is. Do not run `04_apply_guarded.sql` again: the function already exists, so it
would stop with an error.
