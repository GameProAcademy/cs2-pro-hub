# Changing who owns a match

The rule lives in two functions: `public.owns_canonical_match` and `private.caller_canonical_match_ids`. Production has
both since 2026-12-24. The gate is red while they differ. To change the rule, in one pull request:

1. write the migration that changes **both** functions;
2. update the reviewed texts: `owns_canonical_match.sql` here and `docs/database/rls-owned-matches/01_apply.sql`;
3. run `scripts/ci/ownership_gate.py --database` on a disposable PostgreSQL: 0 different answers. If the rule reads a new
   table, add it to the random worlds first;
4. append a revision to `contract.json` with both new digests, and list the migration under `writers`;
5. update the md5 values in `03_verify.sql` and run `lab/make_guarded.py`.
