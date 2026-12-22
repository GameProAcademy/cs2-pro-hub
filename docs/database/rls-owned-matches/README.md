# RLS: ownership of matches checked once instead of once per row

Status (2026-12-22): **proposal, not applied**. Production was only read. Waiting for the owner's review.

| File              | Content                                                                         |
| ----------------- | ------------------------------------------------------------------------------- |
| `01_apply.sql`    | Full SQL proposed                                                               |
| `02_rollback.sql` | Return to the current production policies                                       |
| `RESULTS.md`      | Generated: authorization matrix, evaluation counts, buffers, latency            |
| `EXTRA.md`        | Generated: small reads, rollback, sensitivity test, plans inside the function   |
| `lab/`            | Schema, synthetic seed and scripts to repeat everything on a disposable cluster |

The SQL is outside `supabase/migrations` on purpose, so no migration run can pick it up.

## Policies, current and proposed

Only the `USING` expression of four permissive SELECT policies changes. Name, command, role
(`authenticated`) and permissive flag stay the same.

| Table                | Policy                                  | Current `USING`                                          | Proposed `USING`                                                                                      |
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
- **Buffers.** Same call: 104,922 -> 28,688. The production mean is 118,298 per call.

| p50, 20 runs              | Current    | Proposed | Ratio |
| ------------------------- | ---------- | -------- | ----- |
| usage, 3 matches          | 177.2 ms   | 13.2 ms  | 13x   |
| usage, 14 matches         | 780.8 ms   | 26.5 ms  | 30x   |
| usage, 60 matches         | 3,237.8 ms | 86.4 ms  | 37x   |
| kills, 14 matches         | 44.8 ms    | 8.3 ms   | 5x    |
| match results, 14 matches | 95.0 ms    | 9.1 ms   | 10x   |

### `SELECT` alone does not fix it

`(SELECT owns_canonical_match(match_id))` still depends on the row. PostgreSQL turns it into a correlated
SubPlan: the lab plan shows `loops=383760`, and the count stays at 11,704 in the 14-match call.
The proposal works because the subquery has no reference to the row; the plan shows
`hashed SubPlan` with `loops=1`.

## Limits and risks

- Lab times are not production times. The lab CPU is faster; expect the ratio, not the milliseconds.
- The plan was not captured in production under a user's session, so per-row evaluation there is
  inferred from identical definitions and similar buffers, not observed.
- Reading a single event by id costs slightly more: about 1.07 -> 1.13 ms.
- The ownership rule now exists in two places. A future change to `owns_canonical_match` must also
  change the helper. `lab/run_lab.py` detects a difference, but it is not a CI gate yet.
- `arsenal_usage_rows` picks the shot weapon with `LIMIT 1` and no `ORDER BY`. With two different
  weapons on the same tick, a plan change could return the other one. Production has 0 such cases today.
- `match_rounds` in the lab has only the columns that `match_result_inputs` reads.
- Not tested: concurrent load, and the app itself running against the new policies.

## `match_result_inputs`

Found during this work: 869 calls, mean 605 ms, 526 s in total since 2026-12-16. That is more database
time than `arsenal_usage_rows` (242 s). It reads three of the tables above and gains from the same change.

## Repeating the lab

`PGHOST=<socket dir> PGPORT=<port> PGUSER=<superuser> lab/build_lab.sh`, then
`lab/run_lab.py <socket dir> <port> <out dir>` and `lab/03_extra.sh`. The scripts expect a disposable
cluster whose superuser is `supabase_admin`; they drop databases named `eq_*` and `lab_*`.

## If approved

1. Read the four policies again and compare with `02_rollback.sql`.
2. Turn `01_apply.sql` into a migration. It must run as `postgres`, so that the helper's owner reads the
   tables as `owns_canonical_match` does today. `lock_timeout` is 3 s: under contention it aborts.
3. Read `pg_stat_statements` before and after, and repeat a Coach question on the test account.
4. Roll back with `02_rollback.sql` if any check differs.
