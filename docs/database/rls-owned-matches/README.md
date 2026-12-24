# RLS: ownership of matches checked once instead of once per row

Status: **applied in production on 2026-12-24 at 16:33 (Brasília)**, from commit `4cfc742d`. Verifier: 38 PASS, 0 FAIL,
2 NOT COVERED. Record, evidence and limits: `APPLIED.md`. The migration that puts it in the history is in a separate pull
request, [#749](https://github.com/GameProAcademy/cs2-pro-hub/pull/749), not applied.

| File                     | Content                                                                         |
| ------------------------ | ------------------------------------------------------------------------------- |
| `APPLIED.md`             | The application in production: what ran, when, results and what is not covered  |
| `EVIDENCE.md`            | What is proven, and where: lab, disposable Supabase, production                 |
| `RUNBOOK.md`             | Application checklist, rollback plan, decisions and residual risks              |
| `01_apply.sql`           | The change alone, for review. Its header is from before the application         |
| `02_rollback.sql`        | Return to the policies from before the change                                   |
| `03_verify.sql`          | Read-only check, before, after and after a rollback                             |
| `04_apply_guarded.sql`   | Generated: the change plus the checks in one transaction. The file that ran     |
| `RESULTS.md`, `EXTRA.md` | Generated: authorization matrix, evaluation counts, plans, latency, small reads |
| `CONCURRENCY.md`         | Generated: equality and latency under simultaneous users                        |
| `SECURITY.md`            | Generated: attacks on the helper function                                       |
| `LIMIT1.md`              | Generated: two weapons on one tick                                              |
| `VERIFY.md`              | Generated: the verifier against sabotage, guarded application, rollback         |
| `ROWCAP.md`              | Generated: rows kept by the 1,000-row limit of the API                          |
| `rehearsal/`             | Reports of the rehearsal with the real application on a disposable Supabase     |
| `lab/`                   | Schema, synthetic seed and scripts to repeat everything on a disposable cluster |

The SQL is outside `supabase/migrations` on purpose: it ran by hand, once. The four files keep the exact bytes that were
run or checked, so their headers still say `NOT APPLIED`. In the generated reports "current" or "production" means the
policies from before the change, and "proposal" the ones in production now.

## Policies, before and now

Only the `USING` expression of four permissive SELECT policies changes. Name, command, role
(`authenticated`) and permissive flag stay the same.

| Table                | Policy                                  | `USING` before                                           | `USING` now                                                                                           |
| -------------------- | --------------------------------------- | -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `round_events`       | `round_events_select_own`               | `is_staff(auth.uid()) OR owns_canonical_match(match_id)` | `(SELECT is_staff((SELECT auth.uid()))) OR match_id IN (SELECT private.caller_canonical_match_ids())` |
| `match_rounds`       | `match_rounds_select_own`               | `is_staff(auth.uid()) OR owns_canonical_match(match_id)` | `(SELECT is_staff((SELECT auth.uid()))) OR match_id IN (SELECT private.caller_canonical_match_ids())` |
| `round_players`      | `Players read their round players`      | `owns_canonical_match(match_id)`                         | `match_id IN (SELECT private.caller_canonical_match_ids())`                                           |
| `match_participants` | `Players read their match participants` | `owns_canonical_match(match_id)`                         | `match_id IN (SELECT private.caller_canonical_match_ids())`                                           |

Not changed: `owns_canonical_match`, `is_staff`, `caller_account_access()`, MFA, account blocks, the
restrictive `account_access_required` policies, table grants, `arsenal_usage_rows`,
`arsenal_kill_rows`, `match_result_inputs`, and the other policies that use `owns_canonical_match`
(`matches`, `match_sources`, `match_trajectories`, `round_trajectories`, `moment_bookmarks`,
`tactical_annotations`). Staff still does **not** gain `round_players` or `match_participants`.

### The one new object

`private.caller_canonical_match_ids()` returns the caller's matches using the same three branches as
`owns_canonical_match`: owner, linked participant, own demo job. It takes no argument, so nobody can
ask about another user. It is `SECURITY DEFINER`, like the function it mirrors. `authenticated` gets
`EXECUTE` (a policy runs as the querying role) but has no `USAGE` on schema `private`; a direct call
fails with `permission denied for schema private` (tested).

## Results in the lab

PostgreSQL 17.12, the production version and planner settings; 120 matches; per-match volumes close
to production averages; synthetic data only. 87 checks, 0 failures.

- **Authorization.** 26 personas compared with a hand-written expectation, under both policies, on
  five tables, plus 13 argument sets for each of the three functions. Row contents are compared by digest.
- **Sensitivity.** A helper broken on purpose (shared matches removed) is detected.
- **Evaluations.** `arsenal_usage_rows`, 14 matches: `owns_canonical_match` 11,704 -> 0, `is_staff`
  5,656 -> 3, new helper 6. The new count is one per table reference in the plan. It does not grow with
  rows or matches: 3, 14 and 60 matches all give 6.
- **Buffers.** Same call: 104,924 -> 28,690. The production mean is 118,298 per call.

| p50, 20 runs              | Before     | Now     | Ratio |
| ------------------------- | ---------- | ------- | ----- |
| usage, 3 matches          | 177.7 ms   | 12.7 ms | 14x   |
| usage, 14 matches         | 778.5 ms   | 25.7 ms | 30x   |
| usage, 60 matches         | 3,294.2 ms | 89.0 ms | 37x   |
| kills, 14 matches         | 43.1 ms    | 7.8 ms  | 5x    |
| match results, 14 matches | 96.9 ms    | 8.9 ms  | 11x   |

### `SELECT` alone does not fix it

`(SELECT owns_canonical_match(match_id))` still depends on the row. PostgreSQL turns it into a correlated
SubPlan: the lab plan shows `loops=383760`, and the count stays at 11,704 in the 14-match call.
The change works because the subquery has no reference to the row; the plan shows
`hashed SubPlan` with `loops=1`.

## Limits and risks

- Lab times are not production times. The lab CPU is faster; expect the ratio, not the milliseconds.
- The execution plan was not captured in production under a user's session. What was measured there is the time, before and
  after (`APPLIED.md`).
- Reading a single event by id costs slightly more: up to about 0.05 ms.
- The ownership rule now exists in two places. `scripts/ci/ownership_gate.py` keeps them one rule: its static part runs
  in "Main required gates", its database part in the `RLS ownership` workflow.
- `LIMIT 1` without `ORDER BY` in `arsenal_usage_rows`: decision in `RUNBOOK.md`.
- `match_rounds` in the lab has only the columns that `match_result_inputs` reads.
- On Cloudflare Workers the app was used with the new policies only after the application, on the screens listed in
  `APPLIED.md`.

## `match_result_inputs`

Found during this work: 869 calls, mean 605 ms, 526 s in total since 2026-12-16. That is more database
time than `arsenal_usage_rows` (242 s). It reads three of the tables above and gained from the same change: 94 ms to 12 ms on
the test account.

## Repeating the lab

`PGHOST=<socket dir> PGPORT=<port> PGUSER=<superuser> lab/build_lab.sh`, then `lab/run_lab.py`,
`lab/05_concurrency.py` and the numbered `.sh` files; each one states its usage. The cluster must be
disposable, with superuser `supabase_admin`: databases named `eq_*`, `lab_*` and `amb_*` are dropped.

## Next

Merge and migration #749 are decisions of the owner. To go back, `RUNBOOK.md`, section 2.
