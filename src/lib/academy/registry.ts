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

export type TutorialCategory =
  "start" | "matches" | "game" | "training" | "coach" | "import" | "team";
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
    version: 2,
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
      step("first-steps", "upload", [tid("nav-upload")]),
      step("first-steps", "support", [tid("nav-support"), tid("header-menu")]),
    ],
  },
  area("area-matches", "matches", "/matches", [
    ["intro", ["main h1"]],
    ["row", ["[data-match-row]", "[data-match-card]"]],
    ["rule", []],
  ]),
  area("area-match-room", "matches", "/matches/", [
    ["intro", ["[data-match-room]", "main h1"]],
    ["tabs", ["[data-room-tab]", "main nav"]],
    ["coach", ["[data-ask-coach]", "[data-coach-fab]"]],
  ]),
  area("area-xray", "game", "/analysis", [
    ["intro", ["main h1"]],
    ["sections", [...section("player-dna"), ...section("analysis")]],
    ["coach", ["[data-ask-coach]", "[data-coach-fab]"]],
  ]),
  area("area-dna", "game", "/player-dna", [
    ["radar", ["[data-dna-radar-a]"]],
    ["focus", ["[data-dna-focus-card]", "[data-dna-focus]"]],
    ["nodata", []],
  ]),
  area("area-performance", "game", "/performance", [
    ["intro", ["main h1"]],
    ["read", []],
  ]),
  area("area-evolution", "game", "/evolution", [
    ["intro", ["main h1"]],
    ["trend", ["[data-evolution-status]", "main h1"]],
  ]),
  area("area-maps", "game", "/maps", [
    ["card", ["[data-map-identity]", "main h1"]],
    ["gallery", ["[data-map-gallery]"]],
    ["ask", ["[data-map-coach]", "[data-ask-coach]"]],
  ]),
  area("area-arsenal", "game", "/arsenal", [
    ["intro", ["main h1"]],
    ["ranking", ['[data-arsenal-ranking="ranking"]', "main h1"]],
  ]),
  area("area-training", "training", "/training", [
    ["intro", ["main h1"]],
    ["goals", [...section("goals"), "[data-goal]"]],
  ]),
  area("area-coach", "coach", "/coach", [
    ["chat", ["[data-coach-thread]", "main h1"]],
    ["coach", ["[data-my-coach-open]"]],
    ["config", ["[data-coach-personalize]"]],
  ]),
  area("area-upload", "import", "/upload", [
    ["intro", ["main h1"]],
    ["history", ["[data-demo-history]", "main h1"]],
  ]),
  // CS2 PRO TIMES — mandatory on the first use of each team page, for every account (§20).
  area("area-team-activate", "team", "/team/activate", [
    ["intro", ["main h1"]],
    ["request", ["[data-team-request-form]", "[data-team-create-form]", "[data-team-active]"]],
    ["approval", []],
  ]),
  area("area-team", "team", "/team", [
    ["intro", ["main h1"]],
    // member mode points at the roster/invite panel; player mode at the player-hub cards
    ["roster", ["[data-team-roster]", '[data-player-card="finder"]', "[data-player-hub]"]],
    ["invite", ["[data-team-invite-panel]", '[data-player-card="create"]', "[data-player-hub]"]],
  ]),
  area("area-teams-finder", "team", "/teams", [
    ["intro", ["main h1"]],
    ["filters", ["[data-finder-filters]", "main h1"]],
    ["apply", ["[data-finder-team]", "[data-finder-count]"]],
    ["lft", ["[data-lft-quick-edit]", "[data-finder-filters]"]],
  ]),
  // invites now live in /teams, tab "Candidaturas e Convites" (after the finder so the finder is
  // the area tutorial of /teams)
  area("area-team-invites", "team", "/teams", [
    ["intro", ['[data-finder-tab="applications"]', "main h1"]],
    ["consent", ["[data-team-consent-box]", '[data-finder-tab="applications"]', "main h1"]],
  ]),
  area("area-team-recruit", "team", "/team/recruit", [
    ["listing", ["[data-listing-editor]", "main h1"]],
    ["applications", ["[data-team-recruit]"]],
  ]),
  area("area-team-matches", "team", "/team/matches", [
    ["rule", ["[data-team-matches]", "main h1"]],
    ["detect", ["[data-detect-matches]", "main h1"]],
    ["upload", ["[data-team-matches]", "main h1"]],
  ]),
  area("area-team-stats", "team", "/team/stats", [
    ["overview", ["[data-stats-overview]", "[data-team-stats]", "main h1"]],
    ["players", ["[data-stats-players]", "[data-team-stats]", "main h1"]],
    ["mvp", ["[data-stats-mvp]", "[data-team-stats]", "main h1"]],
    ["chemistry", ["[data-stats-chemistry]", "[data-team-stats]", "main h1"]],
  ]),
  area("area-team-lab", "team", "/team/lab", [
    ["boards", ["[data-board-create]", "main h1"]],
    ["live", ["[data-board-list]", "[data-board-create]", "main h1"]],
    ["steps", ["[data-board-create]", "main h1"]],
    ["link", ["[data-board-list]", "[data-board-create]", "main h1"]],
  ]),
  area("area-team-review", "team", "/team/review", [
    ["findings", ["[data-review-findings]", "main h1"]],
    ["session", ["[data-review-create]", "[data-review-sessions]", "main h1"]],
    ["actions", ["[data-review-sessions]", "main h1"]],
  ]),
  area("area-team-coach", "team", "/team/coach", [
    ["scope", ["[data-team-coach]", "main h1"]],
    ["evidence", ["[data-team-coach-thread]", "[data-team-coach]", "main h1"]],
  ]),
  area("area-team-opponents", "team", "/team/opponents", [
    ["link", ["[data-opponent-create]", "[data-opponent-list]", "main h1"]],
    ["report", ["[data-opponent-list]", "main h1"]],
  ]),
  area("area-team-calendar", "team", "/team/calendar", [
    ["events", ["[data-event-create]", "[data-event-list]", "main h1"]],
  ]),
  area("area-team-scout", "team", "/team/scout", [
    ["list", ["[data-scout-list]", "[data-scout-filters]", "main h1"]],
    ["fit", ["[data-fit]", "[data-scout-filters]"]],
    ["tryout", ["[data-tryouts]", "[data-scout-filters]"]],
  ]),
  area("area-team-settings", "team", "/team/settings", [
    ["mine", ["[data-pref-show-publicly]", "main h1"]],
    ["owner", ["[data-team-settings]"]],
  ]),
];

/** CS2 PRO TIMES: team tutorials are mandatory on first use for every account, not only new ones. */
export function isFirstUseMandatory(t: TutorialDefinition): boolean {
  return t.category === "team";
}

function area(
  id: string,
  category: TutorialCategory,
  route: string,
  steps: Array<[string, string[]]>,
): TutorialDefinition {
  // "/matches/" = any match room: steps stay on the page the player opened.
  const fixed = route.endsWith("/") ? undefined : route;
  return {
    id,
    version: 1,
    ...meta(id),
    category,
    route,
    requiredForActivation: false,
    enabled: true,
    steps: steps.map(([sid, target], i) =>
      step(id, sid, target, {
        ...(i === 0 && fixed ? { route: fixed } : {}),
        ...(target.length ? {} : { placement: "center" as const }),
      }),
    ),
  };
}

/**
 * Mission 2 — the area tutorial of a path (started on the player's first visit). Exact paths,
 * plus "/matches/<id>" for the Match Room.
 */
export function areaTutorialFor(pathname: string): TutorialDefinition | null {
  const path = pathname.replace(/\/+$/, "") || "/";
  return (
    TUTORIALS.find((t) => {
      if (!t.enabled || !t.id.startsWith("area-")) return false;
      if (t.route.endsWith("/")) return path.startsWith(t.route) && path.length > t.route.length;
      return path === t.route;
    }) ?? null
  );
}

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
