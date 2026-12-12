# Storage: audit, retention and the owner's policy choice

## How this was gathered

**Source.** Read-only aggregate queries on `storage.buckets`, `storage.objects`, `public.demo_jobs` and `public.uploads`, 2026-12-12 around 01:45–02:20Z. One `STABLE` function, `public.evaluate_demo_deletion_gate`, was also read. Its production body was inspected before relying on its result: no write statements, volatility `s`.

**Limits.** No object was downloaded, listed by name or changed.

## 1. Buckets — CONFIRMED

| Bucket | Public | Size limit | MIME types | Objects | Bytes | Date range |
| --- | --- | --- | --- | --- | --- | --- |
| `demos` | no | 2 GiB | any | 55 | 18,199,492,131 (18.2 GB) | 2026-10-14 … 2026-12-08 |
| `cs2-raw-evidence` | no | 16 MiB | application/json, application/gzip | 4,738 | 609,728,438 | 2026-09-16 … 2026-12-08 |
| `r5-forensic-staging` | no | 500 MiB | any | 1 | 473,748,061 | 2026-09-23 |
| `avatars` | no | 200 KiB | any | 0 | 0 | — |
| `team-media` | no | 3 MiB | png/jpeg/webp | 0 | 0 | — |

**Finding S1.** The repository migrations do not create `demos`, `cs2-raw-evidence` or `avatars`; only `team-media` is created there, and `r5-forensic-staging` is altered. Their settings exist only in production. The table above is the record needed to recreate them.

## 2. Integrity between the database and `demos` — CONFIRMED (aggregates)

| Check | Result |
| --- | --- |
| Objects referenced by `demo_jobs.storage_path` | 55 / 55 |
| Objects referenced by `uploads.storage_path` | 55 / 55 |
| Orphan objects (no reference) | 0 |
| Live job paths (not marked deleted) without an object | 0 |
| Jobs marked deleted whose object is still present | 0 |
| Job `file_size` ≠ object size | 0 |
| `uploads` whose object is gone | 16 (12 deleted by the retention flow and failed uploads) |
| Jobs with `demo_sha256` | 67 / 67 |
| `demo_sha256` values shared by more than one job | 8 (re-uploads and attempts, by design) |

`raw_evidence_artifacts` (53) plus `raw_evidence_chunks` (4,685) is 4,738, exactly the object count in `cs2-raw-evidence`.

**Checksums.**
- The storage metadata has an `eTag` on all objects. This is the provider's ETag (MD5 for single-part uploads), not a SHA-256.
- The authoritative content hash is `demo_jobs.demo_sha256` / `uploads.demo_sha256`. It is held in the **database**, so a database backup preserves the means to verify any copy of a demo.

## 3. Retention as it stands — CONFIRMED

| Item | Value |
| --- | --- |
| Policy version | `demo-retention-v1` on all 67 jobs |
| `retain_until` | between 2026-09-12 and 2026-12-09: **every** job's retention date has passed |
| Deletion gate (`evaluate_demo_deletion_gate`), 55 present objects | **43 `ELIGIBLE`** (13,965,924,072 B); 12 `CANONICAL_PERSISTENCE_INCOMPLETE` (4,233,568,059 B) |
| Cleanup attempts recorded | 1 job attempted, 1 deletion verified |
| `pg_cron` job for demo cleanup | none in the 11 scheduled jobs. Whether another path triggers cleanup is NOT VERIFIED. |

**Finding S2.** Under the product's own retention rule, 43 of the 55 stored demos are already due for deletion. Whenever the cleanup path runs, they are removed by design. Any backup policy must not keep copies longer than the product promises to keep the originals. Otherwise the backup itself breaks the retention commitment.

## 4. Policy for the other objects (documented; no change made)

| Data | Where | Backed up by | Recovery if lost | Retention |
| --- | --- | --- | --- | --- |
| Original demos (`demos`) | Storage | nothing independent today | re-upload by the player (Option A) or encrypted copy (Option B) | `retain_until`, `demo-retention-v1` |
| RAW evidence (`cs2-raw-evidence`) | Storage | nothing independent | regenerate by re-parsing the demo, if the demo still exists; otherwise the canonical rows remain the result of record | follows the job; immutable while it exists (`prevent_raw_evidence_mutation`) |
| Forensic staging (`r5-forensic-staging`) | Storage | nothing | not reproducible: a historical forensic copy | owner to decide |
| Parse results (matches, rounds, events, metrics) | Database | the database backup (Lovable daily + export) | database restore | product data |
| Temporary parser files | worker `/tmp/parser` | not needed | none needed (deleted after each parse) | seconds |
| Reports produced by these tools | local / CI artifacts | not needed (reproducible) | re-run | CI artifacts 30 days |
| Backup copies (database export, Option B objects) | owner-chosen encrypted location | — | — | see `DATABASE_BACKUP_RUNBOOK.md` §5 and §6 here |
| Orphans | none today (0) | — | `reconcile` reports them; deletion only through the existing cleanup functions | — |

No production cleanup was executed.

## 5. The owner's choice: Option A or Option B

Prices are list prices read on 2026-12-12. Exchange rates and taxes are not included.

| | **A: re-upload by the player** | **B: independent encrypted copy** |
| --- | --- | --- |
| What is kept | Metadata and SHA-256 of every demo, in the database (already true) | The same, plus an encrypted copy of selected demos outside Lovable Storage |
| Cost today (18.2 GB; 4.2 GB if only non-eligible demos) | R$ 0 | Backblaze B2: US$ 6.95 per TB-month, first 10 GB free. Cloudflare R2: US$ 0.015 per GB-month, 10 GB-month free. At 18.2 GB either is well under US$ 1 per month. A local encrypted disk has a one-off hardware cost only. |
| Privacy | No extra copy of user files | An extra copy of user files with a third party or on a disk. It must be encrypted before upload and deleted when the original is deleted (§3). |
| Capacity | — | B2 and R2 have no practical limit at this size |
| Complexity | none | Medium: client-side encryption, a key the owner keeps, a copy job, deletion propagation, a periodic restore test |
| Recovery after losing Storage | Only demos the players still have, re-uploaded and re-parsed. Results already in the database stay intact. | All copied demos, verified by SHA-256 against the database |
| Risk of permanent loss | Demos no player keeps are lost. Results are not lost: they live in the database. | Limited to demos not copied or past retention |

**Not selected here: the choice is the owner's (A3).** Nothing has been copied. If B is chosen, destination, key custody and cost need a specific approval (A4). The copy procedure and the one-object restore test are in `STORAGE_BACKUP_RUNBOOK.md` and `STORAGE_RESTORE_RUNBOOK.md`.

Price sources:
- Backblaze B2, https://www.backblaze.com/cloud-storage/pricing: US$ 6.95/TB per 30 days, 10 GB free.
- Cloudflare R2, https://developers.cloudflare.com/r2/pricing/: US$ 0.015/GB-month, 10 GB-month free, no egress fee.
