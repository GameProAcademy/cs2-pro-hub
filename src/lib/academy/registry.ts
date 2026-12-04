/**
 * GUIDED ACADEMY — the declarative tutorial registry. A tutorial is data: the engine
 * (`AcademyProvider` + `TutorialOverlay`) knows nothing about any specific page. Adding a
 * tutorial = adding an entry here + its i18n keys (`tut.<id>.*`). See
 * docs/guided-academy/TUTORIAL_AUTHORING.md.
 *
 * Targets are CSS selectors, tried in order; the first VISIBLE match is spotlighted (so one step
 * can point at the sidebar on desktop and at the bottom bar on mobile). Prefer
 * `[data-tutorial-id="…"]` anchors; a step whose targets are all absent is shown centred with a
 * note, never blocking the tour.
 */
import type { TranslationKey } from "@/i18n";

export type TutorialCategory = "start" | "matches" | "game" | "training" | "coach" | "import";
export type Placement = "auto" | "top" | "bottom" | "left" | "right" | "center";

export interface TutorialStep {
  id: string;
  /** CSS selectors; the first visible element wins. Empty = centred card (no spotlight). */
  target: string[];
  /** Route the step lives on; the engine navigates there first when needed. */
  route?: string;
  titleKey: TranslationKey;
  descriptionKey: TranslationKey;
  placement?: Placement;
  /** "next" = the player presses Next; "click" = clicking the spotlighted element also advances. */
  interaction?: "next" | "click";
  /** How long to wait for a target to appear after navigation (ms). */
  waitFor?: number;
  optional?: boolean;
}

export interface TutorialDefinition {
  id: string;
  version: number;
  titleKey: TranslationKey;
  descriptionKey: TranslationKey;
  category: TutorialCategory;
  /** Where the tutorial starts. */
  route: string;
  /** Started automatically after the account activation. */
  requiredForActivation: boolean;
  prerequisites?: string[];
  enabled: boolean;
  steps: TutorialStep[];
}

const tid = (id: string) => `[data-tutorial-id="${id}"]`;
/** Sidebar link on desktop, bottom bar on mobile, section chip inside an area. */
const nav = (area: string) => [tid(`nav-${area}`), tid(`bottom-${area}`)];
const section = (path: string) => [tid(`nav-section-${path}`), tid(`area-section-${path}`)];
const k = (id: string, step: string, part: "title" | "body") =>
  `tut.${id}.${step}.${part}` as TranslationKey;

function step(
  tutorial: string,
  id: string,
  target: string[],
  extra: Partial<TutorialStep> = {},
): TutorialStep {
  return {
    id,
    target,
    titleKey: k(tutorial, id, "title"),
    descriptionKey: k(tutorial, id, "body"),
    placement: "auto",
    interaction: "next",
    waitFor: 2500,
    ...extra,
  };
}

const meta = (id: string) => ({
  titleKey: `tut.${id}.title` as TranslationKey,
  descriptionKey: `tut.${id}.desc` as TranslationKey,
});

export const TUTORIALS: TutorialDefinition[] = [
  {
    id: "first-steps",
    version: 1,
    ...meta("first-steps"),
    category: "start",
    route: "/dashboard",
    requiredForActivation: true,
    enabled: true,
    steps: [
      step("first-steps", "welcome", [], { route: "/dashboard", placement: "center" }),
      step("first-steps", "home", nav("home"), { route: "/dashboard" }),
      step("first-steps", "matches", nav("matches")),
      step("first-steps", "game", nav("game")),
      step("first-steps", "training", nav("training")),
      step("first-steps", "coach", [tid("nav-coach"), "[data-coach-fab]"]),
      step("first-steps", "upload", [tid("nav-upload"), tid("header-upload")]),
      step("first-steps", "academy", [tid("nav-academy"), tid("header-menu")]),
    ],
  },
  {
    id: "matches-vs-game",
    version: 1,
    ...meta("matches-vs-game"),
    category: "matches",
    route: "/matches",
    requiredForActivation: false,
    enabled: true,
    steps: [
      step("matches-vs-game", "matches", nav("matches"), { route: "/matches" }),
      step("matches-vs-game", "list", ["[data-match-row]", "[data-match-card]", "main h1"], {
        route: "/matches",
      }),
      step("matches-vs-game", "game", nav("game"), { route: "/analysis" }),
      step("matches-vs-game", "rule", [], { placement: "center" }),
    ],
  },
  {
    id: "match-room",
    version: 1,
    ...meta("match-room"),
    category: "matches",
    route: "/matches",
    requiredForActivation: false,
    enabled: true,
    steps: [
      step("match-room", "open", ["[data-match-row]", "[data-match-card]"], {
        route: "/matches",
        interaction: "click",
      }),
      step("match-room", "tabs", [tid("room-tabs"), "main nav", "main h1"]),
      step("match-room", "moments", section("moments"), { route: "/moments", optional: true }),
    ],
  },
  {
    id: "my-game",
    version: 1,
    ...meta("my-game"),
    category: "game",
    route: "/analysis",
    requiredForActivation: false,
    enabled: true,
    steps: [
      step("my-game", "xray", ["main h1"], { route: "/analysis" }),
      step("my-game", "dna", section("player-dna"), { route: "/analysis" }),
      step("my-game", "performance", section("performance"), { route: "/analysis" }),
      step("my-game", "evolution", section("evolution"), { route: "/analysis" }),
      step("my-game", "maps", section("maps"), { route: "/analysis" }),
      step("my-game", "arsenal", section("arsenal"), { route: "/analysis" }),
    ],
  },
  {
    id: "training-coach",
    version: 1,
    ...meta("training-coach"),
    category: "training",
    route: "/training",
    requiredForActivation: false,
    enabled: true,
    steps: [
      step("training-coach", "training", ["main h1"], { route: "/training" }),
      step("training-coach", "goals", section("goals"), { route: "/training" }),
      step("training-coach", "coach", [tid("nav-coach"), "[data-coach-fab]"], {
        route: "/training",
      }),
    ],
  },
  {
    id: "import-matches",
    version: 1,
    ...meta("import-matches"),
    category: "import",
    route: "/upload",
    requiredForActivation: false,
    enabled: true,
    steps: [
      step("import-matches", "upload", ["main h1"], { route: "/upload" }),
      step("import-matches", "accounts", [], { placement: "center" }),
      step("import-matches", "academy", [tid("nav-academy"), tid("header-menu")]),
    ],
  },
];

export function getTutorial(id: string): TutorialDefinition | null {
  return TUTORIALS.find((t) => t.id === id && t.enabled) ?? null;
}

/** Registry invariants (also enforced by the unit tests). */
export function validateRegistry(list: ReadonlyArray<TutorialDefinition> = TUTORIALS): string[] {
  const errors: string[] = [];
  const ids = new Set<string>();
  for (const t of list) {
    if (ids.has(t.id)) errors.push(`duplicate tutorial ${t.id}`);
    ids.add(t.id);
    if (!t.steps.length) errors.push(`${t.id}: no steps`);
    const stepIds = new Set<string>();
    for (const s of t.steps) {
      if (stepIds.has(s.id)) errors.push(`${t.id}: duplicate step ${s.id}`);
      stepIds.add(s.id);
      if (s.route && !s.route.startsWith("/")) errors.push(`${t.id}.${s.id}: bad route`);
    }
    for (const p of t.prerequisites ?? [])
      if (!list.some((o) => o.id === p)) errors.push(`${t.id}: unknown prerequisite ${p}`);
  }
  return errors;
}

/** Pure: the step index a stored progress resumes at (out-of-range or version change = 0). */
export function resumeIndex(
  t: Pick<TutorialDefinition, "version" | "steps">,
  stored: { version: number; step: number } | null | undefined,
): number {
  if (!stored || stored.version !== t.version) return 0;
  return stored.step >= 0 && stored.step < t.steps.length ? stored.step : 0;
}
