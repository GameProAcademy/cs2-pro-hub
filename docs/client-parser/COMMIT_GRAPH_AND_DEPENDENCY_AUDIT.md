# P1.1 + P2 — commit graph and dependency audit (Phase B)

Built from `git log --graph`, `git merge-base`, `git cherry` and the PR commit lists. Written **before** any cherry-pick, rebase or merge.

## 1. Map before consolidation

```
c6413d5d  common base (main at fork time)
│
├── main ── 32 commits (PX 2.0: #601–#613, merges by the owner account) ──► 91a613c0  (main now)
│
└── P1.1  a14c3eab ─ 6ac0d1ea ─ d4980133 ─ 2f928cc2 ─ eb1500c5 ─ b1afc1e9 ─ ff7810f2 ─ 63d461bb   (#604 head)
                                                                                         │
    P2                                                                                   └─ 8aae78af ─ 10c878d7 ─ f039f4ac ─ 2f4c3341 ─ 9fe14d71 ─ b2f3f76d   (#612 head)
```

| Fact                                      | Evidence                                                                                                                                                                                                                                                    |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Common base of P1.1, P2 and `main`        | `git merge-base origin/main 63d461bb` = `c6413d5d`                                                                                                                                                                                                          |
| P2 really depends on P1.1                 | `git merge-base --is-ancestor 63d461bb b2f3f76d`: true. P2 changes 15 files that P1.1 also changes: the step Worker, step protocol, glue, columns, service, types, runtime, artifact, manifest, build script and their tests. It cannot apply without them. |
| Commits only in P1.1                      | 8: `a14c3eab`…`63d461bb`                                                                                                                                                                                                                                    |
| Commits only in P2                        | 6: `8aae78af`, `10c878d7`, `f039f4ac`, `2f4c3341`, `9fe14d71`, `b2f3f76d`                                                                                                                                                                                   |
| How the PR history shows the dependency   | #612 lists all 14 commits, because it targets `main` while P1.1 is not merged. That is correct and was stated in the #612 body. #604 lists only its 8 commits.                                                                                              |
| Commits repeated in `main`                | None: `git cherry origin/main b2f3f76d` gives 14 `+` and 0 `-`.                                                                                                                                                                                             |
| Duplicated changes                        | None. P2 changes P1.1 files only additively (new export, new functions, new test cases). No P1.1 commit is repeated or re-applied in P2.                                                                                                                    |
| New commits in `main` since the fork      | 32, all PX 2.0 (UI, Times workspace, Turnstile, brand, docs), merged by the owner account between `c6413d5d` and `91a613c0`                                                                                                                                 |
| Content conflicts with `main`             | None. A dry-run `git merge --no-commit origin/main` merges automatically on both heads (aborted, nothing committed).                                                                                                                                        |
| Architecture conflicts with `main`        | None found. The only parser-area file `main` changed is the POC route title (`client-parser-poc.tsx`, "CS2 PRO INSIGHTS"), which neither branch edits.                                                                                                      |
| Risk of overwriting recent `main` changes | Low. A merge commit keeps `main`'s versions; neither branch edits any of the 131 files `main` changed except through the merge.                                                                                                                             |

## 2. Consolidation strategy (chosen and why)

| Option                                                             | Decision                                                                                                                                                                                          |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rebase P1.1 and P2 onto `main`                                     | **Rejected.** Rewrites published, shared history; AGENTS.md forbids it, and the #604 checkpoint `63d461bb` would disappear from the branch.                                                       |
| Cherry-pick into new branches                                      | **Rejected.** Duplicates commits with new SHAs and breaks the traceability to the CI runs and reports.                                                                                            |
| Merge `origin/main` into P1.1, then merge the updated P1.1 into P2 | **Chosen.** No rewrite. `63d461bb` and `b2f3f76d` stay in the history. P2 receives `main` through P1.1, so the two branches share exactly the same consolidation merge and nothing is duplicated. |

After consolidation (done in Phase C/D):

```
P1.1:  63d461bb ─ 69e7535b (merge origin/main 91a613c0, automatic) ─ 7bcad0bd (P1.1 consolidation note)
P2:    b2f3f76d ─ 4d4a153d (merge 7bcad0bd, automatic) ─ consolidation documents
```

- Neither merge changed a P1.1 or P2 code file.
- `git diff 63d461bb 69e7535b` restricted to the parser folders is empty.
- `git diff b2f3f76d 4d4a153d` restricted to `src/lib/client-parser`, `public/client-parser` and `scripts/client-parser` is empty.
