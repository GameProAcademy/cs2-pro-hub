# RPO / RTO: measured versus estimated

**Measured** means timed in this mission (lab, CI run 48919914983). **Documented** means stated by Lovable. **Estimated** means derived, and labelled so.

## RPO (how much data can be lost)

| Component | Today | Basis |
| --- | --- | --- |
| Database, platform restore (L1) | **up to 24 h** | Documented: one backup per day, restore to a daily point only, no PITR |
| Database, if the Lovable project itself is lost | **unbounded today**: no independent copy exists | No export has ever been taken (none recorded). With A2 monthly: up to about 31 days. |
| Demo files (`demos`) | **unbounded**: no copy | 43 of 55 are due for deletion by policy anyway. Option A relies on players; Option B makes it the copy frequency. |
| RAW evidence (`cs2-raw-evidence`) | unbounded: no copy | Regenerable only from the demo |
| Queue / jobs | same as the database | Jobs and messages share the dump's snapshot (proven: same anomalies before and after restore) |
| Railway worker | 0 for code and dependencies | Backup & Recovery 1.0, proven |

**Note.** Daily L1 backups are documented but **not verified** (A2 step 1).

## RTO (how long recovery takes)

| Stage | Lab measured (2.3 MB archive) | Production estimate (188 MB database) |
| --- | --- | --- |
| Get the backup | — | Export: Lovable runs it asynchronously and e-mails when done (duration **unknown**). Download of a compressed archive: minutes. |
| Verify the archive (SHA-256 + TOC) | < 1 s | < 1 min |
| Start the target | 7.2 s (container) | `supabase start` on a laptop: a few minutes (image pull on first run) |
| Restore | 1.2 s | **Estimated** 2–10 min (`pg_restore -j2`, 107k `round_events` rows, about 440 indexes) |
| Repair + reapply settings | < 1 s | < 1 min + owner time for values |
| Validation (inventory + compare + reconcile) | 0.3 s | < 2 min |
| Storage | 0.06 s (synthetic) | Option A: depends on players. Option B: download plus decrypt of 18.2 GB, **estimated** 30–90 min at 50–100 Mbit/s. |
| **Total, database only** | **≈ 10 s machine time** | **Estimated 30–60 min** plus the export's own lead time and owner availability |
| Platform restore (L1, same project) | not tested (it replaces production) | Documented: database unavailable "for a few minutes" |

**RTO is not measured on production data.** That needs A2. The A2 drill must record its own timings here.

## Proposed objectives (the owner decides)

| | RPO | RTO |
| --- | --- | --- |
| Database (L1) | 24 h | 1 h |
| Database (independent, L2 monthly) | 31 days | 4 h |
| Demo files | Option A: no objective. Option B: 7 days. | Option B: 4 h |

## A2 measurements (real export): pending

The A2 run records, per stage:
- inventory;
- export start;
- export ready;
- download done;
- manifest;
- encryption;
- copy 1;
- copy 2;
- target start;
- restore;
- PGMQ repair;
- inventory + compare;
- reconcile;
- probes;
- total.

The script writes the machine stages to `shareable/a2-summary.json`. The owner supplies the panel and copy times.

| | Value |
| --- | --- |
| Lovable automatic backup: latest point (owner-verified) | — |
| Independent export: point in time | — |
| Interval between independent exports | — (none before A2) |
| Last point effectively recoverable outside Lovable | — |
| Real restore time / total recovery time | — |

**The lab's seconds for a 2.3 MB archive are not extrapolated to production.**
