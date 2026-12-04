# Guided Academy 1.0

Interactive tutorials that spotlight the real UI.

* Registry (data only): `src/lib/academy/registry.ts` — `first-steps` (auto-started after
  activation), `matches-vs-game`, `match-room`, `my-game`, `training-coach`, `import-matches`.
* Engine: `src/components/academy/AcademyProvider.tsx` (start/next/prev/stop, progress, route
  navigation, autostart) and `TutorialOverlay.tsx` (spotlight cut-out, pulse ring, card; bottom
  sheet under 640 px; ← → Esc; focus to the step title; `aria-live` step counter; reduced motion
  disables the pulse and smooth scroll).
* Geometry (pure): `src/lib/academy/geometry.ts`.
* Tutorial centre: `/academy` (menu entry "Academia guiada"), tutorials by category, progress,
  replay/restart, glossary (**Partidas** = each match individually → Match Room; **Meu Jogo** =
  aggregated view; Match Room, Score, DNA, Raio-X, "—" = no data ≠ zero, identity in the demo).
* Progress is localStorage only (`cs2pro.academy.v1`), a UX preference; tutorials unlock nothing.
* Telemetry: `tutorial_started`, `tutorial_completed`, `tutorial_abandoned`.
