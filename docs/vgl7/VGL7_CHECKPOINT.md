# VGL 7.0 — Checkpoint (Tactical Intelligence & Match Experience)

Last updated: 2026-12-03 (session `session_012aG79D5h8yCsYxNjWpDaHG`). Plan and inventory:
`VGL7_IMPLEMENTATION_PLAN.md`. Data rules: `VGL7_DATA_GOVERNANCE.md`. Tests:
`VGL7_TEST_STRATEGY.md`. Production: `VGL7_FINAL_VALIDATION.md`.

| Step                                                                                                                           | State                                                                                 |
| ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------- |
| Audit (main `2297de75`, #503 already merged)                                                                                   | DONE                                                                                  |
| PR #507: tactical replay, mini replay (Duels/Deaths), observed movement + sampled presence, detonation map, DNA evidence links | MERGED (`7d874831`)                                                                   |
| PR #508: tactical drawing (`tactical_annotations`), economy flow, mini replay in Moments, docs                                 | MERGED (`0570cdb1`)                                                                   |
| Migration `20261203140000_vgl7_tactical_annotations`                                                                           | APPLIED in production (owner authorization), RLS + IDOR probe OK                      |
| Production publish and validation                                                                                              | DONE: deploys `9b226b11` (#507) and `9c5b27aa` (#508); see `VGL7_FINAL_VALIDATION.md` |

Not done (see the plan for the reasons):

- lineup library;
- Coach integration of the new views;
- grenade arcs and HP/armour, which are not in any contract;
- real mobile devices and a real installed mobile PWA.
