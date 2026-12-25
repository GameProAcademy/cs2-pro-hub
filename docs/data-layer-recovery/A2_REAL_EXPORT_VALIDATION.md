# A2: real production export, isolated restore and forensic validation

**Status: BLOCKED. Waiting for the owner to generate and download the real export.**

Automated path: `a2/autopilot.py run` (see `A2_AUTOPILOT_USER_GUIDE.md`); the manual steps below remain the reference. No real export has been generated, downloaded, verified or restored. Nothing below the owner guide is a result yet. The results section is filled only from the owner's sanitized reports.

## What is ready (proven on the synthetic laboratory archive)

| Item | Evidence |
| --- | --- |
| `dlr.py` support for a real export | Format detection (custom/tar/directory restorable; gzip and plain SQL refused with a clear stop). Every restore error is classified and redacted. Post-restore safety check. Sanitized reconciliation. Report scanner. READ ONLY guard on every production inventory query. 29 unit tests. |
| `a2/run_a2.sh` (owner script) | Exercised in CI against the synthetic archive (run 48924800210): every check PASS except `reconcileConsistent`, which is expected because the synthetic source contains seeded anomalies |
| `a2/negative_tests.sh` (phase 8) | 15/15 PASS in the same run |

## Owner guide

Everything happens on **your** computer. **Never** send the export, a database copy, a password, a key or a screenshot of data to Claude, ChatGPT, GitHub, CI or anyone. Share only the files from `shareable/`, and only after the scan says PASS.

### 0. Prepare (once)

- Docker, Python 3.10+, PostgreSQL **17** client tools (`psql`, `pg_restore`), the Supabase CLI.
- `age` or `gpg` for encryption.
- A clone of the repository on branch `feat/data-layer-backup-recovery-1-0`.
- Pristine local stack:
  1. In an **empty** folder, run `supabase init && supabase start`.
  2. Then `docker ps --format '{{.Names}}' | grep supabase_db_` gives the container name.

  This stack only lends its image and role set. Never put production data in it.
- Worker dependencies, for the probes: `python3 -m pip install -r services/cs2-demo-parser/requirements.txt` (a venv is fine).

### 1. Confirm automatic backups (metadata only)

1. Open **Lovable → project → More → Database → Manage → Backups**.
2. Write down:
   - backups enabled (yes/no);
   - number of restore points;
   - date and time (UTC) of the latest one;
   - the retention you see;
   - any failure or alert.
3. **Do not click Restore.** It replaces production.

### 2. Inventory immediately before the export

In **Manage → SQL**, run these three queries. Each is wrapped in a `READ ONLY` transaction, so it cannot write.

```bash
python3 tools/data-layer-recovery/dlr.py compose summary      # save the JSON cell as source-summary.json
python3 tools/data-layer-recovery/dlr.py compose objects-rows # export the result as source-objects.csv
python3 tools/data-layer-recovery/dlr.py compose rowcounts-rows  # export as source-rowcounts.csv
```

If the editor cannot export CSV, use `compose objects` / `compose rowcounts` (one JSON cell each) and save the JSON.

Then build and check the inventory:

```bash
python3 tools/data-layer-recovery/dlr.py ingest --summary source-summary.json --objects source-objects.csv \
  --rowcounts source-rowcounts.csv --label prod-YYYYMMDD --out prod-YYYYMMDD.inventory.json
```

`ingest` refuses a truncated or altered object list. Write down the time (UTC) you ran the queries.

### 3. Generate the export (owner only)

1. **Manage → Settings → Export project data → Export data → Start export.**
2. Note the time you started it.
3. Wait for the e-mail and note the time.

### 4. Download to your trusted machine

1. Download from **More → Storage**. Note the time when the download finishes.
2. Then run:

```bash
python3 tools/data-layer-recovery/dlr.py detect-format --archive <file>
```

If the format is not `custom`, `tar` or `directory`, **stop** and report only the format name and the extension. A correction will be prepared separately.

### 5. Manifest and verification

```bash
python3 tools/data-layer-recovery/dlr.py archive-manifest --archive <file> --source-inventory prod-YYYYMMDD.inventory.json \
  --label prod-YYYYMMDD --out prod-YYYYMMDD.manifest.json
python3 tools/data-layer-recovery/dlr.py verify-archive --archive <file> --manifest prod-YYYYMMDD.manifest.json
```

### 6. Two independent encrypted copies, each verified

1. **Encrypt** with your key or passphrase, which never leaves you:
   - `age -r <your public key> -o export.age <file>`, or
   - `gpg --symmetric --cipher-algo AES256 <file>`.
2. **Store** two copies:
   - **copy 1** on a physical disk you control;
   - **copy 2** on another device or private destination.
3. **Verify each copy separately:**
   1. Decrypt it to a temporary path.
   2. Run `sha256sum` on the result: it must equal the manifest's SHA-256.
   3. Run `dlr.py verify-archive` on it.
   4. Delete the decrypted temporary file.
4. Note the time each copy took.

### 7. Restore and validate (one command)

```bash
DLR_SOURCE_CONTAINER=<supabase_db_… from step 0> \
  bash tools/data-layer-recovery/a2/run_a2.sh <file> prod-YYYYMMDD.manifest.json prod-YYYYMMDD.inventory.json ./a2-run
bash tools/data-layer-recovery/a2/negative_tests.sh <file> prod-YYYYMMDD.manifest.json prod-YYYYMMDD.inventory.json ./a2-run ./a2-neg
```

The script performs, in this order:
1. verify;
2. an isolated `--network none` target;
3. restore into `recovery`, never into `postgres`;
4. the post-restore safety check;
5. the PGMQ repair, using the sequence value from **your** inventory;
6. structure and row comparison;
7. reconciliation;
8. probes on a second copy;
9. the verdict;
10. the scan.

### 8. Share (sanitized only)

Share:
- the files in `a2-run/shareable/`, only if the scan printed `"result": "PASS"`;
- `a2-neg/negative-tests.json`;
- the metadata from steps 1, 3, 4 and 6.

**Keep private:**
- the export;
- both encrypted copies;
- `a2-run/protected/` (it contains job ids);
- the restored databases (personal data and the production scheduler secret).

### 9. Clean up after the report is accepted

Run `docker rm -f dlr-a2-target`, then delete `a2-run/protected` and `a2-run/sock`.

### 10. The export object in Lovable Storage

**Do not delete it as part of A2.** Deleting it later is a separate decision of yours, taken only after the two copies are verified and the evidence is recorded.

## Results (to be filled from the sanitized reports)

| Item | Value |
| --- | --- |
| Backup identifier / label | — |
| Lovable backups (enabled, points, latest UTC, retention) | — |
| Inventory time (UTC) / export start / export ready / download done | — |
| Format, extension, size, SHA-256 | — |
| Source PostgreSQL version (archive header) / target version | — |
| Manifest: TOC entries, table data per schema | — |
| Copies: copy 1 verified / copy 2 verified (times) | — |
| Restore: result, error count, errors by class, blocking | — |
| Post-restore safety | — |
| PGMQ: before / repair steps / next id / collision | — |
| Compare: strict / platform / normalised / row differences | — |
| Reconciliation (counts) | — |
| Probes | — |
| Negative tests | — |
| Timings (each stage) and total | — |
| RPO / RTO | — |
| Verdict | **BLOCKED** until the above is filled |
