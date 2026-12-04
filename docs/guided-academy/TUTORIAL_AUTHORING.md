# Authoring a tutorial

1. **Anchor the UI.** Add `data-tutorial-id="<id>"` to the element (existing anchors:
   `nav-<area>`, `bottom-<area>`, `nav-section-<path>`, `area-section-<path>`, `nav-upload`,
   `header-upload`, `nav-academy`, `header-menu`; also `[data-coach-fab]`, `[data-match-row]`,
   `[data-match-card]`).
2. **Add the definition** to `TUTORIALS` in `src/lib/academy/registry.ts`:
   ```ts
   {
     id: "my-tutorial", version: 1, ...meta("my-tutorial"), category: "game",
     route: "/analysis", requiredForActivation: false, enabled: true,
     steps: [step("my-tutorial", "intro", [tid("some-anchor"), "main h1"], { route: "/analysis" })],
   }
   ```
   * `target`: selectors tried in order; the first **visible** element wins (list the desktop
     anchor and the mobile one). `[]` = centred card.
   * `route`: the engine navigates there before the step.
   * `interaction: "click"`: clicking the spotlighted element also advances.
   * `waitFor`: ms to wait for the target (default 2500); missing target → centred card + note.
   * Bump `version` when steps change: stored progress of an older version restarts at step 1.
3. **Texts**: `tut.<id>.title`, `tut.<id>.desc`, `tut.<id>.<step>.title`,
   `tut.<id>.<step>.body` in the 5 locales (generator: `tutorialSteps` domain). The unit test
   fails if any key is missing in a locale.
4. Run `npx vitest run src/lib/onboarding` (`validateRegistry` must return `[]`).

Rules: only real areas; never claim an integration does more than it does; no PII in telemetry.
