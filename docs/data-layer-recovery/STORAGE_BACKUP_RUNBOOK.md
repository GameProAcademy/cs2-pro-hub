# Storage backup runbook (Option B only, after owner approval)

**Status: NOT EXECUTED. Applies only if the owner chooses Option B** (`STORAGE_RETENTION_POLICY.md` §5) and approves:
- the destination;
- the cost;
- who holds the encryption key (A4).

Until then nothing on this page may be run against production.

## 0. Preconditions

- **Approval.** The owner records in `OWNER_ACTIONS.md` A3/A4: Option B, the destination, the scope (all demos, or only those not yet eligible for deletion) and the key custodian.
- **Workstation.** The owner's own, with disk encryption on. Do not use a shared machine or CI.
- **Tools.** `age` (or `gpg`) for encryption, `sha256sum`, and the destination's command-line tool (for example `rclone`).
- **Access.** The owner downloads the files from **Lovable → Cloud → Storage → `demos`**. No service key is used, and none is ever pasted into chat, Git or CI.

## 1. Select

Take the list of demo paths to copy, with their size and SHA-256, from the database **as the owner**, in Lovable's SQL editor (read-only `SELECT`):

```sql
SELECT storage_path, file_size, demo_sha256, retain_until
FROM public.demo_jobs
WHERE storage_path IS NOT NULL AND storage_deleted_at IS NULL
ORDER BY storage_path;
```

Save the result as `selection.csv` on the encrypted workstation. It holds user ids inside the paths, so it never goes to Git.

## 2. Download, verify, encrypt

For each file:
1. Download it from Lovable Storage.
2. Run `sha256sum`. It must equal `demo_sha256` from `selection.csv`. If it does not, do not copy it; report it.
3. Encrypt with `age -r <owner public key> -o <name>.age <name>`, then delete the clear file.

Write `manifest.csv` with these columns:
- path
- size
- SHA-256 of the clear file
- SHA-256 of the `.age` file
- `retain_until`
- copy date

## 3. Upload and verify

1. Upload the `.age` files and `manifest.csv`, itself encrypted, to the destination bucket. The bucket is **private** and has object lock or versioning if available.
2. Download one random object back, decrypt it, and check the SHA-256.

## 4. Retention of the copies

A copy is deleted when the original is deleted under `demo-retention-v1`. Repeat monthly:
1. Compare `manifest.csv` with:

   ```sql
   SELECT storage_path FROM public.demo_jobs WHERE storage_delete_verified_at IS NOT NULL;
   ```
2. Delete those copies.

Keep the copy of a demo whose original has been deleted only if the owner approves it in writing. That would extend retention beyond the product policy.

## 5. Evidence

| Item | Where |
| --- | --- |
| Count and total bytes copied | `OWNER_ACTIONS.md` A4 |
| Restore test result (`STORAGE_RESTORE_RUNBOOK.md`) | `OWNER_ACTIONS.md` A4 |
| `manifest.csv` | encrypted, with the backup; never in Git |

## Tooling verified in the lab

The same mechanics were exercised on **synthetic** files in the CI laboratory (`RESTORE_VALIDATION_REPORT.md` §6):
- per-file SHA-256 manifest;
- archive plus archive hash;
- restore into a new directory;
- `dlr.py storage-check` against the database: detected the missing file and the unreferenced file; every other file verified by SHA-256.
