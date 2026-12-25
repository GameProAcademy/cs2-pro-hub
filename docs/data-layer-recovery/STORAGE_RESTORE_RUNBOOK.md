# Storage restore runbook

## A. Verify object integrity — no backup needed

This is the check to run after any incident that may have touched Storage. Read-only.

1. In Lovable's SQL editor, as the owner, run the integrity aggregates from `STORAGE_RETENTION_POLICY.md` §2. That is the same query this audit used: counts only.
2. Expected result:
   - live paths without an object = 0;
   - orphan objects = 0;
   - size mismatches = 0.

   Any non-zero value identifies the jobs involved without exposing file contents.

## B. One-object restore test (Option B, owner)

1. Pick one entry of the backup `manifest.csv`.
2. Download the `.age` file and decrypt it with the owner's key.
3. Check that `sha256sum` equals the manifest **and** `demo_sha256` in `public.demo_jobs` for that path.
4. Do **not** upload it back to production for a test. Upload into a disposable bucket, or keep it local.

**Pass:** both hashes are equal.

## C. Recovery after Storage loss (production decision, owner)

### Order

1. **Database first.**
   - Without the database, there is no way to know what each object should be: its path, size and SHA-256.
   - See `INTEGRATED_DISASTER_RECOVERY.md`.
2. **Recreate the buckets** with the recorded settings (`STORAGE_RETENTION_POLICY.md` §1). This is a Lovable panel or chat action, done by the owner.
3. **Restore objects.**
   - **Option A:** re-upload by players. A new upload creates a new job; results already in the database are not touched.
   - **Option B:** upload the decrypted copies to the original paths.
4. **Verify** with section A, or locally with:

   ```bash
   python3 tools/data-layer-recovery/dlr.py storage-check --dsn <local restored copy> --objects-dir <dir>
   ```

   `storage-check` compares every live reference with the file: missing, size and SHA-256.
5. **Re-parse** only when the owner decides to, through the official worker (`retry_demo_job` / a new upload). Never by replaying old queue messages.

## Lab evidence

The section C order (steps 3 and 4) was exercised with synthetic files. See `RESTORE_VALIDATION_REPORT.md` §6.
