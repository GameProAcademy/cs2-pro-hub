# VGL 7.0 — Design notes (on top of VGLX)

- Colours: CT = `--side-ct` (blue), T = `--side-t` (gold), selection/action = `--primary`
  (lime), danger = `--destructive`. Green never encodes a side.
- Grenade colours: flash light grey, smoke stone, HE red, incendiary orange. Detonations are drawn
  as a point plus a faint halo, never as an arc.
- Replay: the map is the dominant element. Side panels are collapsible `<details>` (drawers on
  tablet/mobile). Touch targets are ≥ 36 px and text is ≥ 12 px (VGLX rule). Timeline markers
  are buttons with an accessible name and a tooltip.
- Mini replay = the same `ReplayPlayer` in `compact` mode: map, controls and a timeline limited
  to the event window, plus "Open the full round".
- Drawing overlay: a separate SVG layer with the same viewBox as the radar; the radar image is
  never modified.
- No new fonts. Existing components are reused: ChartCard, States, GameIcon, the radar assets and
  ToneBadge.
